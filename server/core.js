import { DAYS } from "../src/lib/constants.js";
import { cfgFromCalendars } from "../src/lib/roster.js";
import { pickupWindow } from "../src/lib/pickup.js";
import { planWeek, planIsStale } from "../src/lib/planner.js";
import { shoppingRows, buildListText, buildListJson, buildShareText, pantryAfterOrder, toBuy } from "../src/lib/shopping.js";
import { todayIso, defaultWeekOf, addDays } from "../src/lib/week.js";
import { saveProducts } from "./data.js";
import { snapshotRecipes, weekData } from "../src/lib/snapshot.js";
import { changeWeek } from "../src/lib/cooking.js";
import { leftoverNames } from "../src/lib/fridge.js";
import { applyTweaks } from "../src/lib/tweaks.js";
import { rosterMismatches } from "../src/lib/roster.js";
import { seafoodHit } from "../src/lib/validate.js";
import { withSlot, slotView, slotOf } from "../src/lib/slots.js";
import { startBridge } from "../src/lib/bridge.js";

// Order lifecycle, shared by the HTTP API and the CLI:
//   none -> approved (phone) -> filling (Cowork) -> filled | error -> placed (paid in Rimi, slot booked)
//   approved -> sent (emailed to the shopping assistant) | manual (you shop it yourself from the checklist) -> placed
// Each function works on one order: the regular week (the state itself) or the bridging "food from tonight"
// order — pass withSlot(state, "bridge", fn) for that one (src/lib/slots.js).
// Fresh food whose spare packs can count towards the next order. Raw meat doesn't keep from one order to the next,
// so it is never carried over (freeze it or use it up).
const PERISHABLE = new Set(["Produce", "Dairy & eggs", "Bakery"]);

const sameMeals = (a = {}, b = {}) => (a.breakfast || 0) === (b.breakfast || 0) && (a.dinner || 0) === (b.dinner || 0) && (a.snack || 0) === (b.snack || 0);
const fmtMeals = (c = {}) => `B${c.breakfast || 0} D${c.dinner || 0}${c.snack ? ` S${c.snack}` : ""}`;

export function syncCalendar(state, data, { pilot, partner, personal, weekOf, today = todayIso() }) {
  data = applyTweaks(data, state.tweaks);
  const week = weekOf || defaultWeekOf();
  const newWeek = week !== state.weekOf;
  const calCfg = cfgFromCalendars({ weekOf: week, pilot, partner, settings: state.settings });
  const warnings = rosterMismatches({ pilot, personal, from: addDays(week, -1), to: addDays(week, 6) });
  // The calendars are read again through the week. Only days whose calendar changed since the last read
  // are updated, so a day you set by hand stays as you set it.
  const prev = !newWeek && state.cfgCalendar?.weekOf === week ? state.cfgCalendar.cfg : null;
  const cfg = prev
    ? Object.fromEntries(DAYS.map((d) => [d, sameMeals(prev[d], calCfg[d]) ? { ...state.cfg[d], note: calCfg[d].note, ...(calCfg[d].away ? { away: true } : { away: undefined }) } : calCfg[d]]))
    : calCfg;
  // An order already on its way isn't re-planned behind your back: the change is shown instead.
  const sent = !newWeek && state.order?.weekOf === week && !["none", "error"].includes(state.order.status);
  if (sent) {
    const changed = DAYS.filter((d) => !sameMeals(state.cfg[d], cfg[d]));
    const drift = changed.map((d) => `${d} ${fmtMeals(state.cfg[d])} → ${fmtMeals(cfg[d])}`);
    return {
      ...state,
      calendarSyncedAt: new Date().toISOString(),
      calendarWarnings: [...warnings, ...(drift.length ? [`The calendars changed after the order was sent: ${drift.join(", ")}. Adjust the days by hand if the list should change.`] : [])],
    };
  }
  // Moving on to a later week keeps the current one (being cooked) as state.cooking.
  const moved = newWeek ? changeWeek(state, data, week, today) : state;
  const next = {
    ...moved,
    weekOf: week,
    cfg,
    cfgCalendar: { weekOf: week, cfg: calCfg },
    calendarSyncedAt: new Date().toISOString(),
    pickup: pickupWindow({ date: addDays(week, -1), pilot, personal, settings: state.settings }),
    calendarWarnings: warnings,
    locks: newWeek ? {} : state.locks,
    pickupDate: newWeek ? null : state.pickupDate,
    range: newWeek ? null : state.range,
    have: newWeek ? {} : state.have,
  };
  // Re-syncing a week that's already planned keeps the meals (and any swaps) unless the days changed.
  const keep = !newWeek && state.plan && !planIsStale(state.plan, cfg);
  next.plan = keep ? state.plan : planWeek({ cfg, filters: next.filters, data, ratings: state.ratings, history: state.history, locks: next.locks, diet: state.settings.diet, leftovers: leftoverNames(state.fridge, todayIso()) });
  // An order already sent or filled for this week survives a re-sync that leaves the plan unchanged.
  next.order = keep && state.order?.weekOf === week ? state.order : { status: "none", weekOf: week };
  return next;
}

export function approve(state, data) {
  if (!state.plan) throw new Error("No plan to approve");
  if (state.order?.weekOf === state.weekOf && state.order?.status === "placed") throw new Error("This week's order is already placed in Rimi");
  const today = todayIso();
  // Re-approving the same week starts again from the pantry as it was before the first approval.
  const sameWeek = state.order?.weekOf === state.weekOf && state.order?.pantryBefore;
  const pantryBefore = sameWeek ? state.order.pantryBefore : state.pantry;
  const base = { ...state, pantry: pantryBefore };
  // Re-sending the same week keeps the recipes saved with its order; a new order saves the current ones.
  data = weekData(applyTweaks(data, state.tweaks), state);
  const recipes = snapshotRecipes(state.plan, data);
  const extras = (state.settings.diet?.extras || []).filter((e) => e.on);
  // Last check before anything is bought: no fish or seafood (shellfish allergy), including your own changes to recipes.
  for (const r of [...recipes.dinners, ...recipes.breakfasts, ...recipes.snacks]) {
    const hit = seafoodHit([r.name, ...r.ingredients.map((i) => i.n), ...(r.steps || [])].join("\n"));
    if (hit) throw new Error(`Not sent: "${r.name}" mentions "${hit}". No fish or seafood in this household — swap that meal first.`);
  }
  for (const e of extras) if (seafoodHit(e.n)) throw new Error(`Not sent: "${e.n}" looks like fish or seafood.`);
  for (const a of state.adds?.[state.weekOf] || []) if (seafoodHit(`${a.n} ${a.p || ""}`)) throw new Error(`Not sent: "${a.n}" looks like fish or seafood.`);
  const rows = shoppingRows({ plan: state.plan, cfg: state.cfg, data, state: base, today });
  if (!toBuy(rows).length) throw new Error("Nothing to buy — everything is ticked as at home");
  const text = buildListText({ plan: state.plan, cfg: state.cfg, rows });
  const when = { pickupDate: state.pickupDate || null, range: state.range || null };
  const json = buildListJson({ plan: state.plan, cfg: state.cfg, rows, data, weekOf: state.weekOf, today, pickup: state.pickup, ...when });
  const brief = buildShareText({ rows, weekOf: state.weekOf, pickup: state.pickup, today, ...when });
  const entry = {
    weekOf: state.weekOf,
    dinners: state.plan.blocks.map((b) => b.id),
    breakfasts: state.plan.breakfasts.map((b) => b.id),
    at: new Date().toISOString(),
  };
  return {
    ...state,
    pantry: pantryAfterOrder({ rows, pantry: pantryBefore, products: data.products, today }),
    history: [...state.history.filter((h) => h.weekOf !== state.weekOf), entry].slice(-26),
    order: { status: "approved", weekOf: state.weekOf, approvedAt: new Date().toISOString(), pantryBefore, text, json, brief, recipes, extras, spare: spareOf(rows, data.products) },
  };
}

// What's left of the fresh packs an order buys (half a bag of carrots…). A bridging order's spare counts
// against the next order's list (state.carry); long-life items are the pantry's job.
export const spareOf = (rows, products = {}) =>
  rows.filter((r) => r.leftover > 0 && !r.have && PERISHABLE.has(r.c) && !products[r.n]?.lastsWeeks).map((r) => ({ n: r.n, u: r.u, c: r.c, q: r.leftover }));

// Approve one order. A bridging order also hands its spare packs to the next order.
export function approveSlot(state, data, slot = "main") {
  if (slotOf(slot) === "main") {
    // The regular order uses up the bridge's spare; re-sending the same week starts again from it.
    const again = state.order?.weekOf === state.weekOf && state.order?.status !== "none" && "carryBefore" in state.order;
    const carry = again ? state.order.carryBefore : state.carry;
    const next = approve({ ...state, carry }, data);
    return { ...next, carry: null, order: { ...next.order, carryBefore: carry ?? null } };
  }
  const next = withSlot(state, "bridge", (v) => approve(v, data));
  const b = next.bridge;
  return { ...next, carry: { date: b.pickupDate || b.range.from, items: b.order.spare || [] } };
}

// Cancel one order (the pantry goes back to before it). Cancelling the bridge also drops its carried spare.
export function cancelSlot(state, slot = "main") {
  const before = state.order?.carryBefore;
  const next = withSlot(state, slot, (v) => ({ ...v, pantry: v.order.pantryBefore || v.pantry, order: { status: "none", weekOf: v.weekOf } }));
  if (slotOf(slot) === "bridge") return { ...next, carry: null };
  return before !== undefined ? { ...next, carry: before } : next;
}

// "Food from tonight": a bridging order for the rest of this week (replaces one that wasn't sent yet).
export function startBridgeIn(state, data, opts) {
  const b = state.bridge;
  if (b && !["none", "error"].includes(b.order?.status)) throw new Error("A food-from-tonight order is already on its way. Cancel it first to start again.");
  data = applyTweaks(data, state.tweaks);
  const bridge = startBridge(state, data, { leftovers: leftoverNames(state.fridge, todayIso()), ...opts });
  return { ...state, bridge, carry: null };
}

export function clearBridge(state) {
  const b = state.bridge;
  if (b && !["none", "error"].includes(b.order?.status)) throw new Error("Cancel the order first.");
  return { ...state, bridge: null, carry: null };
}

// You'll shop this one yourself in the Rimi app, ticking items off in Galds; Cowork leaves it alone.
export function markManual(state) {
  if (state.order.status !== "approved") throw new Error(`Order is "${state.order.status}", not "approved"`);
  return { ...state, order: { ...state.order, status: "manual", manualAt: new Date().toISOString(), got: {} } };
}

// Tick an item off the shop-by-hand checklist.
export function tickItem(state, name, on = true) {
  if (!["manual", "sent", "filled"].includes(state.order.status)) throw new Error("Nothing to tick off");
  const got = { ...(state.order.got || {}) };
  if (on) got[name] = true;
  else delete got[name];
  return { ...state, order: { ...state.order, got } };
}

// The email is on its way. The phone can leave; the cart task must not fill this order.
export function markSending(state) {
  if (state.order.status !== "approved") throw new Error(`Order is "${state.order.status}", not "approved"`);
  return { ...state, order: { ...state.order, status: "sending" } };
}

// The list went to the shopping assistant by email: nothing on the Mac fills this cart.
export function markEmailed(state, to) {
  if (!["approved", "sending"].includes(state.order.status)) throw new Error(`Order is "${state.order.status}", not waiting to send`);
  return { ...state, order: { ...state.order, status: "sent", sentTo: to, sentAt: new Date().toISOString() } };
}

// The background email finished. A cancel or a newer send in the meantime wins.
export function finishEmail(state, slot, { approvedAt, to, error }) {
  return withSlot(state, slot, (v) => {
    if (v.order?.status !== "sending" || v.order.approvedAt !== approvedAt) return v;
    return error ? failOrder(v, error) : markEmailed(v, to);
  });
}

export function startFilling(state) {
  if (state.order.status !== "approved") throw new Error(`Order is "${state.order.status}", not "approved"`);
  return { ...state, order: { ...state.order, status: "filling", fillingAt: new Date().toISOString() } };
}

// Result written by the Rimi skill (rimi-cart.json). Also teaches the product map what was bought.
export function applyResult(state, data, result) {
  if (!["approved", "filling", "sent"].includes(state.order.status)) throw new Error(`Order is "${state.order.status}"`);
  const products = { ...data.products };
  let learned = 0;
  [...(result.added || []), ...(result.substituted || [])].forEach((a) => {
    if (!a?.item || !a.product || !products[a.item]) return;
    const p = { ...products[a.item], product: a.product };
    if (a.packLabel) p.packLabel = a.packLabel;
    if (typeof a.packQty === "number" && a.packQty > 0) p.packQty = a.packQty;
    if (typeof a.price === "number" && a.price > 0) p.price = Math.round(a.price * 100) / 100;
    products[a.item] = p;
    learned++;
  });
  if (learned) saveProducts(products);
  return {
    ...state,
    order: {
      ...state.order,
      status: "filled",
      filledAt: new Date().toISOString(),
      result: {
        cartTotal: result.cartTotal ?? null,
        added: (result.added || []).length,
        substituted: result.substituted || [],
        notFound: result.notFound || [],
        notes: result.notes || [],
        suggestedSlot: [result.suggestedSlot, result.pickupSlot].find((x) => typeof x === "string")?.slice(0, 80) ?? null,
        discountCode: typeof result.discountCode === "string" ? result.discountCode.slice(0, 30) : null,
        discount: typeof result.discount === "number" && result.discount > 0 ? Math.round(result.discount * 100) / 100 : null,
      },
    },
  };
}

const ANSWERABLE = new Set(["sent", "sending", "filled"]);

// lum1nou5 said yes or no to one pickup slot. This does not book it and does not change the order.
export function answerSlot(state, yes, at = `${new Date().toISOString()}.${Math.random().toString(36).slice(2, 8)}`) {
  const status = state.order?.status || "none";
  if (!ANSWERABLE.has(status)) throw new Error(`Order is "${status}", nothing to answer`);
  return {
    ...state,
    order: {
      ...state.order,
      slotAnswer: { yes: !!yes, at, emailed: null, error: null },
    },
  };
}

// The short yes/no email finished. A newer answer in the meantime wins. A failure stays on the answer, not the order.
export function noteSlotEmail(state, slot, { at, emailed = false, error = null }) {
  return withSlot(state, slot, (v) => {
    const a = v.order?.slotAnswer;
    if (!a || a.at !== at) return v;
    return {
      ...v,
      order: {
        ...v.order,
        slotAnswer: {
          ...a,
          emailed: emailed ? new Date().toISOString() : null,
          error: error ? String(error).slice(0, 300) : null,
        },
      },
    };
  });
}

// The person says the cart is ready. The app has not seen tofu's reply and has not opened Rimi.
export function markCartReady(state) {
  const status = state.order?.status || "none";
  if (status !== "sent") throw new Error(`Order is "${status}", not sent`);
  return {
    ...state,
    order: {
      ...state.order,
      status: "filled",
      filledAt: new Date().toISOString(),
      readySource: "app",
      result: null,
    },
  };
}

export function failOrder(state, message) {
  return { ...state, order: { ...state.order, status: "error", error: String(message).slice(0, 500), failedAt: new Date().toISOString() } };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DEFAULT_PLACE = "Rimi Spice, Lielirbes iela 29, Rīga";

// The user booked a pickup slot and paid: found on Rimi's "Mani pasūtījumi" page by the cart task
// (source "rimi") or entered in the app (source "app"). Re-booking another time keeps the calendar
// event but marks it out of date, so the next Cowork run moves it.
export function markBooked(state, { date, from, to, total, orderNo, place, source = "app" } = {}) {
  const order = state.order || {};
  if (!order.weekOf || ["none", "filling"].includes(order.status)) throw new Error(`Order is "${order.status || "none"}", nothing to book`);
  if (!HHMM.test(from || "") || !HHMM.test(to || "") || from >= to) throw new Error("Pickup time must be HH:MM–HH:MM");
  const day = date || state.pickupDate || addDays(order.weekOf, -1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Pickup date must be YYYY-MM-DD");
  const prev = state.booked?.weekOf === order.weekOf ? state.booked : null;
  const moved = prev && (prev.date !== day || prev.from !== from || prev.to !== to);
  const num = (x) => (x === undefined || x === null || x === "" ? null : Number(String(x).replace(",", ".")));
  const booked = {
    weekOf: order.weekOf,
    date: day,
    from,
    to,
    total: num(total) ?? prev?.total ?? order.result?.cartTotal ?? null,
    orderNo: orderNo ? String(orderNo).slice(0, 30) : prev?.orderNo ?? null,
    place: place ? String(place).slice(0, 120) : prev?.place ?? DEFAULT_PLACE,
    source: source === "rimi" ? "rimi" : "app",
    at: new Date().toISOString(),
    calendar: prev?.calendar ? { ...prev.calendar, stale: prev.calendar.stale || !!moved } : null,
  };
  return { ...state, booked, order: { ...order, status: "placed", placedAt: order.placedAt || booked.at } };
}

// The cart task created (or moved) the Google Calendar event for the booked pickup.
export function markInCalendar(state, eventId) {
  if (!state.booked) throw new Error("No booked pickup");
  if (!eventId) throw new Error("Usage: in-calendar <eventId>");
  return { ...state, booked: { ...state.booked, calendar: { eventId: String(eventId).slice(0, 200), at: new Date().toISOString(), stale: false } } };
}

// What the cart task should do about the booked pickup's calendar event: null, "create" or "update".
export function calendarTodo(booked, today = todayIso()) {
  if (!booked || booked.date < today) return null;
  if (!booked.calendar) return "create";
  return booked.calendar.stale ? "update" : null;
}
