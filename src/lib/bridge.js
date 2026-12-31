import { DAYS, ingKey } from "./constants.js";
import { addDays, mondayOf, rigaLocal, fmtMinutes } from "./week.js";
import { planWeek, planDinners } from "./planner.js";
import { dietAllows } from "./diet.js";
import { isStaple, pantryStock } from "./shopping.js";
import { fridgeStock } from "./fridge.js";
import { orderActive } from "./snapshot.js";

// "Food from tonight": a bridging order for the days left this week, when the regular Sunday order
// didn't happen. It lives in state.bridge next to the regular week (top-level weekOf/plan/order), with the
// same fields (see SLOT_KEYS in slots.js), plus its own pickup day and the dates it feeds:
//   { id, createdAt, weekOf (this Monday), range: { from, to (this Sunday) }, pickupDate, cfg, plan, have, locks,
//     pickup, order, emergency, tonight }
// Days before the pickup are zeroed; the pickup day gets dinner only (if it fits) and only quick dinners.

// Long-life basics added to a bridging order so a missed week never means an empty kitchen.
// Library names, so they merge with recipe ingredients and the pantry remembers them.
export const DEFAULT_EMERGENCY = [
  { n: "Pasta", q: 500, u: "g", c: "Pantry", on: true },
  { n: "Canned tomatoes", q: 800, u: "g", c: "Pantry", on: true },
  { n: "Canned chickpeas", q: 800, u: "g", c: "Pantry", on: true },
  { n: "Red lentils", q: 500, u: "g", c: "Pantry", on: true },
  { n: "Rice", q: 400, u: "g", c: "Pantry", on: true },
  { n: "Frozen berries", q: 500, u: "g", c: "Frozen", on: true },
];

const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const TRAVEL_MIN = 30; // pickup to kitchen
const QUICK_MIN = 30; // tonight's dinner is one of the "Under 30 min" ones
const LAST_SLOT = 21 * 60; // later slot starts aren't worth planning around
export const ACTIVE_STATUSES = ["approved", "sending", "filling", "filled", "sent", "manual", "placed"];
const isActive = (order) => !!order && ACTIVE_STATUSES.includes(order.status);

// Earliest realistic Rimi Drive pickup: now + the time a cart fill takes, on the half hour, never before
// settings.pickupEarliest; after the last useful slot it moves to tomorrow.
export function earliestPickup(now = new Date(), settings = {}) {
  const { date, minutes } = rigaLocal(now);
  const lead = Number.isFinite(settings.fillLeadMin) ? settings.fillLeadMin : 120;
  const floor = toMin(settings.pickupEarliest || "12:00");
  const start = Math.max(floor, Math.ceil((minutes + lead) / 30) * 30);
  if (start <= LAST_SLOT) return { date, from: start };
  return { date: addDays(date, 1), from: Math.max(floor, Math.ceil(lead / 30) * 30 + 8 * 60) };
}

// Can tonight's dinner come from this order? Food arrives at pickup + travel, then a quick dinner.
export function tonightFits(now = new Date(), settings = {}) {
  const today = rigaLocal(now).date;
  const p = earliestPickup(now, settings);
  const by = toMin(settings.latestDinner || "20:30");
  if (p.date !== today) return { fits: false, possible: false, pickup: p, ready: null, reason: "no pickup slot left today" };
  const ready = p.from + TRAVEL_MIN + QUICK_MIN;
  return {
    fits: ready <= by,
    possible: true,
    pickup: p,
    ready,
    reason: ready <= by ? `food home ${fmtMinutes(p.from + TRAVEL_MIN)}, dinner by ${fmtMinutes(ready)}` : `earliest pickup ${fmtMinutes(p.from)}, so dinner around ${fmtMinutes(ready)}`,
  };
}

// Is there food ordered for today? "bridge" | "main" | "history" (an order was sent for this week) | null.
export function coversToday(state, today) {
  const monday = mondayOf(today);
  const b = state.bridge;
  if (b && isActive(b.order) && b.range && b.range.from <= addDays(today, 1) && today <= b.range.to) return "bridge";
  if (state.weekOf === monday && orderActive(state) && state.order.status !== "error") return "main";
  // Next week may already be on screen while this week's sent order is still being cooked.
  if (state.order?.weekOf === monday && isActive(state.order) && state.order.status !== "error") return "main";
  if (state.cooking?.weekOf === monday && state.cooking.plan) return "cooking";
  if ((state.history || []).some((h) => h.weekOf === monday)) return "history";
  return null;
}

// Weekly minimum of vegetarian dinners, scaled to the days a bridging order covers.
const scaledDiet = (diet, days) => (diet ? { ...diet, minVeg: Math.round(((diet.minVeg || 0) * days) / 7) } : diet);
const byFirstDay = (a, b) => DAYS.indexOf(a.days[0]) - DAYS.indexOf(b.days[0]);

// Meals for a bridging order: the regular planner for the days after the pickup, and one quick dinner
// (never a batch) on the pickup day itself.
export function planBridge({ cfg, pickupDay, filters, data, ratings = {}, history = [], diet, leftovers = [], locks = {}, rng = Math.random }) {
  const dinnerDays = DAYS.filter((d) => cfg[d].dinner > 0).length;
  const ctx = { data, ratings, history, leftovers, rng };
  const rest = { ...cfg, [pickupDay]: { ...cfg[pickupDay], dinner: 0 } };
  let plan = planWeek({ ...ctx, cfg: rest, filters, diet: scaledDiet(diet, dinnerDays), locks });
  if (cfg[pickupDay]?.dinner > 0) {
    const only = Object.fromEntries(DAYS.map((d) => [d, d === pickupDay ? cfg[d] : { ...cfg[d], dinner: 0 }]));
    const used = new Set(plan.blocks.map((b) => b.id));
    const quickData = { ...data, dinners: data.dinners.filter((r) => !used.has(r.id) || locks[pickupDay] === r.id) };
    const tonight = planDinners({ ...ctx, data: quickData, cfg: only, locks, diet: { ...(diet || {}), minVeg: 0 }, filters: { ...filters, quickOnly: true, vegOnly: false, mealPrep: false } });
    plan = { ...plan, blocks: [...tonight, ...plan.blocks].sort(byFirstDay) };
  }
  return plan;
}

// A new bridging order from now until this Sunday. calendarCfg: this week's meals from the calendars
// (cfgFromCalendars for this Monday), else everyone at home.
export function startBridge(state, data, { now = new Date(), includeTonight, emergency = true, calendarCfg = null, leftovers = [], rng } = {}) {
  const today = rigaLocal(now).date;
  const monday = mondayOf(today);
  const sunday = addDays(monday, 6);
  const fit = tonightFits(now, state.settings);
  const pickup = fit.pickup;
  if (pickup.date > sunday) throw new Error("Nothing left of this week to order for — plan next week instead.");
  const tonight = (includeTonight ?? fit.fits) && pickup.date === today;
  const household = state.settings.household || 2;
  const cfg = {};
  DAYS.forEach((d, i) => {
    const date = addDays(monday, i);
    const c = calendarCfg?.[d] || { dinner: household, breakfast: household, snack: 0, note: "" };
    if (date < pickup.date) cfg[d] = { dinner: 0, breakfast: 0, snack: 0, note: "" };
    else if (date === pickup.date) cfg[d] = { ...c, breakfast: 0, snack: 0, dinner: date === today && !tonight ? 0 : c.dinner };
    else cfg[d] = { ...c };
  });
  const pickupDay = DAYS[DAYS.indexOf("Mon") + Math.round((Date.parse(pickup.date) - Date.parse(monday)) / 864e5)];
  const fed = DAYS.filter((d) => cfg[d].dinner || cfg[d].breakfast || cfg[d].snack);
  if (!fed.length) throw new Error("No meals left to cover this week — plan next week instead.");
  const from = addDays(monday, DAYS.indexOf(fed[0]));
  const plan = planBridge({ cfg, pickupDay, filters: state.filters, data, ratings: state.ratings, history: state.history, diet: state.settings.diet, leftovers, rng });
  return {
    id: `bridge-${today}-${rigaLocal(now).minutes}`,
    createdAt: new Date(now).toISOString(),
    weekOf: monday,
    range: { from, to: sunday },
    pickupDate: pickup.date,
    cfg,
    plan,
    have: {},
    locks: {},
    pickup: { date: pickup.date, label: pickup.date === today ? "Today" : "Tomorrow", status: "book", from: fmtMinutes(pickup.from), to: "22:00", busy: [] },
    order: { status: "none", weekOf: monday },
    calendarSyncedAt: calendarCfg ? new Date(now).toISOString() : null,
    emergency: !!emergency,
    tonight,
  };
}

// Plan the rest of this week again from today, tonight's dinner included (a quick one), e.g. around what a
// fridge check found. Works on a slot view of the bridge; its order stays as it is, so the list offers
// "Send again" when it changed. This week's own history entry is ignored so its recipes can come back.
export function replanFromToday(view, data, { today, leftovers = [], rng = Math.random } = {}) {
  const idx = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${view.weekOf}T12:00:00Z`)) / 864e5);
  const todayDay = DAYS[idx];
  if (!todayDay) throw new Error("This order's week is over.");
  const household = view.settings.household || 2;
  const cfg = {};
  DAYS.forEach((d, i) => {
    const c = view.cfg[d] || { dinner: 0, breakfast: 0, snack: 0, note: "" };
    if (i < idx) cfg[d] = { ...c, dinner: 0, breakfast: 0, snack: 0 };
    else if (i === idx) cfg[d] = { ...c, breakfast: 0, snack: 0, dinner: c.dinner || household };
    else cfg[d] = { ...c };
  });
  const locks = Object.fromEntries(Object.entries(view.locks || {}).filter(([d]) => DAYS.indexOf(d) > idx));
  const plan = planBridge({
    cfg, pickupDay: todayDay, filters: view.filters, data, ratings: view.ratings,
    history: (view.history || []).filter((h) => h.weekOf !== view.weekOf), diet: view.settings.diet, leftovers, locks, rng,
  });
  return { ...view, cfg, plan, locks, range: { from: today, to: view.range?.to || addDays(view.weekOf, 6) } };
}

// The long-life basics a bridging order adds (as weekly-extra style rows).
export const emergencyExtras = (settings, bridge) =>
  bridge?.emergency ? (settings?.emergency || DEFAULT_EMERGENCY).filter((e) => e.on !== false).map((e) => ({ n: e.n, q: e.q, u: e.u, c: e.c, on: true, emergency: true })) : [];

// Dinners you could make tonight from what's at home (staples, pantry, fridge leftovers), best first.
export function atHomeDinners(data, state, today, n = 3) {
  const products = data.products || {};
  const has = (i) => {
    if (isStaple(i.n, state.settings.staples)) return true;
    const stock = pantryStock(i.n, state.pantry || {}, products, today);
    if (stock === null || (stock !== undefined && stock >= i.q)) return true;
    return fridgeStock(state.fridge, i, today) >= i.q;
  };
  return data.dinners
    .filter((r) => dietAllows(r, state.settings.diet) && state.ratings?.[r.id] !== "never")
    .map((r) => {
      const missing = r.ingredients.filter((i) => !has(i));
      return { id: r.id, name: r.name, time: r.time, missing: [...new Set(missing.map((i) => i.n))], score: 1 - missing.length / r.ingredients.length, keys: missing.map(ingKey) };
    })
    .filter((x) => x.score >= 0.5)
    .sort((a, b) => b.score - a.score || a.time - b.time)
    .slice(0, n);
}
