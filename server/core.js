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

// Order lifecycle, shared by the HTTP API and the CLI:
//   none -> approved (phone) -> filling (Cowork) -> filled | error -> placed (paid in Rimi, slot booked)

export function syncCalendar(state, data, { pilot, partner, personal, weekOf, today = todayIso() }) {
  data = applyTweaks(data, state.tweaks);
  const week = weekOf || defaultWeekOf();
  const newWeek = week !== state.weekOf;
  const cfg = cfgFromCalendars({ weekOf: week, pilot, partner, settings: state.settings });
  // Moving on to a later week keeps the current one (being cooked) as state.cooking.
  const moved = newWeek ? changeWeek(state, data, week, today) : state;
  const next = {
    ...moved,
    weekOf: week,
    cfg,
    calendarSyncedAt: new Date().toISOString(),
    pickup: pickupWindow({ date: addDays(week, -1), pilot, personal, settings: state.settings }),
    locks: newWeek ? {} : state.locks,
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
  const rows = shoppingRows({ plan: state.plan, cfg: state.cfg, data, state: base, today });
  if (!toBuy(rows).length) throw new Error("Nothing to buy — everything is ticked as at home");
  const text = buildListText({ plan: state.plan, cfg: state.cfg, rows });
  const json = buildListJson({ plan: state.plan, cfg: state.cfg, rows, data, weekOf: state.weekOf, today, pickup: state.pickup });
  const brief = buildShareText({ rows, weekOf: state.weekOf, pickup: state.pickup });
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
    order: { status: "approved", weekOf: state.weekOf, approvedAt: new Date().toISOString(), pantryBefore, text, json, brief, recipes, extras },
  };
}

// The list went to the shopping assistant by email: nothing on the Mac fills this cart.
export function markEmailed(state, to) {
  if (state.order.status !== "approved") throw new Error(`Order is "${state.order.status}", not "approved"`);
  return { ...state, order: { ...state.order, status: "sent", sentTo: to, sentAt: new Date().toISOString() } };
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
  const day = date || addDays(order.weekOf, -1);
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
