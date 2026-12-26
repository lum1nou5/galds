import { DAYS } from "./constants.js";
import { defaultWeekOf, todayIso } from "./week.js";
import { DEFAULT_DIET, sanitizeDiet } from "./diet.js";
import { weekData } from "./snapshot.js";
import { sanitizeCooking, sanitizeMade } from "./cooking.js";
import { sanitizeFridge, sanitizeCarry } from "./fridge.js";
import { DEFAULT_EMERGENCY } from "./bridge.js";
import { withRecipes } from "./snapshot.js";
import { sanitizeTweaks } from "./tweaks.js";

// The whole app state is one JSON document. It lives on the Mac server (state/galds.json)
// and is mirrored in the browser's localStorage so the app also works without the server.
export const DEFAULT_STAPLES = ["Flour", "Sugar", "Honey", "Onion", "Red onion", "Milk"];

// Before a calendar sync, assume everyone is home for breakfast and dinner every day.
export const defaultCfg = (household = 2) => {
  const o = {};
  DAYS.forEach((d) => {
    o[d] = { dinner: household, breakfast: household, snack: 0, note: "" };
  });
  return o;
};

export const defaultState = () => ({
  rev: 0,
  weekOf: defaultWeekOf(),
  cfg: defaultCfg(),
  calendarSyncedAt: null,
  cfgCalendar: null,
  filters: { vegOnly: false, quickOnly: false, mealPrep: false, prepSize: 2, lessWaste: true },
  plan: null, // { blocks: [{days, id}], breakfasts: [{id, days}], snacks: [{id, days}] }
  locks: {}, // day -> dinner id kept by "Plan again"
  have: {}, // ingredient key -> true (have it, skip) / false (buy even if the pantry says we have it)
  settings: { household: 2, staples: DEFAULT_STAPLES, budget: null, dinnerCutoff: "20:00", earlyCheckin: "07:00", pickupEarliest: "12:00", pickupFrom: "14:00", pickupTo: "18:00", diet: DEFAULT_DIET, assistant: { via: "claude", email: "" }, emergency: DEFAULT_EMERGENCY, latestDinner: "20:30", fillLeadMin: 120, usualHidden: [] },
  pickupDate: null, // own pickup day (a "food from tonight" order); null = the Sunday before weekOf
  range: null, // { from, to } dates the order feeds when it isn't the whole Mon–Sun week
  pickup: null, // { date, label, status: "book" | "manual", from, to, busy, reason } for the order's Rimi Drive pickup
  ratings: {}, // recipe id -> "love" | "never"
  history: [], // [{ weekOf, dinners: [ids], breakfasts: [ids], at }]
  pantry: {}, // ingredient name -> { at: "YYYY-MM-DD", qty: number|null, u } (null qty = plenty)
  order: { status: "none" }, // none | approved | filling | filled | placed | error
  // The Rimi Drive pickup the user booked (and paid) for the latest order; outlives the order so it still shows
  // on pickup day after the next week is planned. { weekOf, date, from, to, total, orderNo, place, source, at, calendar }
  booked: null,
  cooking: null, // the week being cooked while the next one is planned: { weekOf, cfg, plan, recipes } (src/lib/cooking.js)
  tweaks: {}, // your changes to recipes (amounts, swapped ingredients), src/lib/tweaks.js
  fridge: null, // leftovers from the last fridge photo: { date, items, unmatched } (src/lib/fridge.js)
  made: {}, // what was actually made, per date: { "2026-10-26": { breakfast: "omelette" } }
  bridge: null, // a "food from tonight" order for the rest of this week, next to the regular one (src/lib/bridge.js)
  carry: null, // spare packs from the bridge, counted off the next list: { date, items } (src/lib/fridge.js)
  nudged: {}, // reminders already pushed: key -> ISO time (server/nudge.js)
  calendarWarnings: [], // roster vs personal calendar disagreements from the last sync
  calendarErrors: [], // calendar links that failed on the last sync
  // From imported Rimi receipts (server/receipts.js): spend per order and the things bought again and again.
  purchases: null, // { updatedAt, orders: [{ date, total, items }], usual: [{ key, n, name, times, of, per, unit, price, date }] }
  adds: {}, // one-off additions to a week's list ("usual buys"): weekOf -> [{ n, q, u, c }]
});

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const int = (v, lo, hi, dflt) => (Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);

// Returns a complete, valid state from anything stored (including the v1 localStorage shape).
export function sanitizeState(stored, data) {
  const s = defaultState();
  if (!obj(stored)) return s;
  if (Number.isInteger(stored.rev)) s.rev = stored.rev;
  if (/^\d{4}-\d{2}-\d{2}$/.test(stored.weekOf || "")) s.weekOf = stored.weekOf;
  if (obj(stored.settings)) {
    const st = stored.settings;
    s.settings.household = int(st.household, 1, 8, 2);
    if (Array.isArray(st.staples)) s.settings.staples = st.staples.filter((x) => typeof x === "string" && x.trim());
    if (typeof st.budget === "number" && st.budget > 0) s.settings.budget = st.budget;
    if (/^\d\d:\d\d$/.test(st.dinnerCutoff || "")) s.settings.dinnerCutoff = st.dinnerCutoff;
    if (/^\d\d:\d\d$/.test(st.earlyCheckin || "")) s.settings.earlyCheckin = st.earlyCheckin;
    for (const k of ["pickupEarliest", "pickupFrom", "pickupTo"]) if (/^\d\d:\d\d$/.test(st[k] || "")) s.settings[k] = st[k];
    s.settings.diet = sanitizeDiet(st.diet);
    // Usual buys you don't want suggested (keys from src/lib/receipts.js usualBuys).
    if (Array.isArray(st.usualHidden)) s.settings.usualHidden = st.usualHidden.filter((x) => typeof x === "string").slice(0, 60);
    // Who fills the Rimi cart on Send: Claude on the Mac, or an email to your shopping assistant.
    if (st.assistant && typeof st.assistant === "object") {
      const email = typeof st.assistant.email === "string" ? st.assistant.email.trim().slice(0, 120) : "";
      const via = st.assistant.via === "email" && email ? "email" : st.assistant.via === "hand" ? "hand" : "claude";
      s.settings.assistant = { via, email };
    }
    if (Array.isArray(st.emergency))
      s.settings.emergency = st.emergency.filter((e) => e && typeof e.n === "string" && typeof e.q === "number" && e.q > 0 && typeof e.u === "string" && typeof e.c === "string").map((e) => ({ n: e.n, q: e.q, u: e.u, c: e.c, on: e.on !== false }));
    if (/^\d\d:\d\d$/.test(st.latestDinner || "")) s.settings.latestDinner = st.latestDinner;
    s.settings.fillLeadMin = int(st.fillLeadMin, 30, 360, 120);
  }
  if (obj(stored.cfg)) {
    DAYS.forEach((d) => {
      const c = stored.cfg[d] || {};
      // v1 shape: { dinner: bool, breakfast: bool, people }
      const legacyPeople = int(c.people, 1, 8, s.settings.household);
      const meal = (v) => (typeof v === "boolean" ? (v ? legacyPeople : 0) : int(v, 0, 8, 0));
      s.cfg[d] = { dinner: meal(c.dinner), breakfast: meal(c.breakfast), snack: meal(c.snack), note: typeof c.note === "string" ? c.note : "", ...(c.away === true ? { away: true } : {}) };
    });
  }
  if (typeof stored.calendarSyncedAt === "string") s.calendarSyncedAt = stored.calendarSyncedAt;
  // The days as the calendars last gave them (to tell calendar changes from changes made by hand).
  if (obj(stored.cfgCalendar) && typeof stored.cfgCalendar.weekOf === "string" && obj(stored.cfgCalendar.cfg) && DAYS.every((d) => obj(stored.cfgCalendar.cfg[d])))
    s.cfgCalendar = { weekOf: stored.cfgCalendar.weekOf, cfg: Object.fromEntries(DAYS.map((d) => { const c = stored.cfgCalendar.cfg[d]; return [d, { dinner: int(c.dinner, 0, 8, 0), breakfast: int(c.breakfast, 0, 8, 0), snack: int(c.snack, 0, 8, 0) }]; })) };
  if (obj(stored.pickup) && typeof stored.pickup.date === "string") s.pickup = stored.pickup;
  if (ISO.test(stored.pickupDate || "")) s.pickupDate = stored.pickupDate;
  if (obj(stored.range) && ISO.test(stored.range.from || "") && ISO.test(stored.range.to || "")) s.range = { from: stored.range.from, to: stored.range.to };
  if (obj(stored.filters)) {
    for (const k of ["vegOnly", "quickOnly", "mealPrep", "lessWaste"]) if (typeof stored.filters[k] === "boolean") s.filters[k] = stored.filters[k];
    if ([2, 3].includes(stored.filters.prepSize)) s.filters.prepSize = stored.filters.prepSize;
  }
  // A plan may use recipes saved with this week's order that have since changed or left the library.
  const order = obj(stored.order) && typeof stored.order.status === "string" ? stored.order : null;
  s.plan = sanitizePlan(stored.plan, order ? weekData(data, { order, weekOf: s.weekOf }) : data);
  for (const k of ["locks", "have", "ratings", "pantry"]) if (obj(stored[k])) s[k] = stored[k];
  if (Array.isArray(stored.history)) s.history = stored.history.slice(-26);
  if (obj(stored.order) && typeof stored.order.status === "string") s.order = stored.order;
  if (obj(stored.booked) && typeof stored.booked.date === "string") s.booked = stored.booked;
  s.cooking = sanitizeCooking(stored.cooking);
  s.made = sanitizeMade(stored.made);
  s.fridge = sanitizeFridge(stored.fridge);
  s.tweaks = sanitizeTweaks(stored.tweaks);
  s.bridge = sanitizeBridge(stored.bridge, data);
  s.carry = sanitizeCarry(stored.carry);
  if (obj(stored.nudged)) s.nudged = Object.fromEntries(Object.entries(stored.nudged).filter(([, v]) => typeof v === "string").slice(-30));
  for (const k of ["calendarWarnings", "calendarErrors"]) if (Array.isArray(stored[k])) s[k] = stored[k].filter((x) => typeof x === "string").slice(0, 10);
  s.purchases = sanitizePurchases(stored.purchases);
  s.adds = sanitizeAdds(stored.adds);
  return s;
}

const CATEGORIES = ["Produce", "Meat & poultry", "Dairy & eggs", "Bakery", "Frozen", "Pantry"];
export const validAdd = (a) => obj(a) && typeof a.n === "string" && a.n.trim() && typeof a.q === "number" && a.q > 0 && typeof a.u === "string" && CATEGORIES.includes(a.c);

// One-off additions, kept for the weeks still open (the last three).
export function sanitizeAdds(adds, today = todayIso()) {
  if (!obj(adds)) return {};
  const cutoff = new Date(Date.parse(`${today}T12:00:00Z`) - 21 * 864e5).toISOString().slice(0, 10);
  const out = {};
  for (const [week, list] of Object.entries(adds)) {
    if (!ISO.test(week) || week < cutoff || !Array.isArray(list)) continue;
    const items = list.filter(validAdd).map((a) => ({
      n: a.n.trim().slice(0, 80), q: a.q, u: a.u, c: a.c,
      ...(typeof a.p === "string" ? { p: a.p.slice(0, 120) } : {}),
      ...(typeof a.price === "number" ? { price: a.price } : {}),
    }));
    if (items.length) out[week] = items.slice(0, 30);
  }
  return out;
}

export function sanitizePurchases(p) {
  if (!obj(p) || !Array.isArray(p.orders) || !Array.isArray(p.usual)) return null;
  return {
    updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : null,
    orders: p.orders.filter((o) => obj(o) && ISO.test(o.date || "")).slice(-26),
    usual: p.usual.filter((u) => obj(u) && typeof u.name === "string" && typeof u.key === "string").slice(0, 40),
  };
}

// A bridging order (src/lib/bridge.js); dropped once the days it feeds are over.
export function sanitizeBridge(b, data, today = todayIso()) {
  if (!obj(b) || !ISO.test(b.weekOf || "") || !obj(b.range) || !ISO.test(b.range.from || "") || !ISO.test(b.range.to || "")) return null;
  if (b.range.to < today || !obj(b.order) || typeof b.order.status !== "string") return null;
  const cfg = {};
  DAYS.forEach((d) => {
    const c = obj(b.cfg?.[d]) || {};
    cfg[d] = { dinner: int(c.dinner, 0, 8, 0), breakfast: int(c.breakfast, 0, 8, 0), snack: int(c.snack, 0, 8, 0), note: typeof c.note === "string" ? c.note : "", ...(c.away === true ? { away: true } : {}) };
  });
  return {
    id: typeof b.id === "string" ? b.id : `bridge-${b.range.from}`,
    createdAt: typeof b.createdAt === "string" ? b.createdAt : null,
    weekOf: b.weekOf,
    range: { from: b.range.from, to: b.range.to },
    pickupDate: ISO.test(b.pickupDate || "") ? b.pickupDate : b.range.from,
    cfg,
    plan: sanitizePlan(b.plan, b.order.recipes ? withRecipes(data, b.order.recipes) : data),
    have: obj(b.have) || {},
    locks: obj(b.locks) || {},
    pickup: obj(b.pickup) && typeof b.pickup.date === "string" ? b.pickup : null,
    order: b.order,
    calendarSyncedAt: typeof b.calendarSyncedAt === "string" ? b.calendarSyncedAt : null,
    emergency: b.emergency !== false,
    tonight: !!b.tonight,
  };
}

// Drop a saved plan if it points at recipes that have since been removed from the data.
export function sanitizePlan(plan, data) {
  if (!obj(plan) || !Array.isArray(plan.blocks) || !Array.isArray(plan.breakfasts)) return null;
  const okDays = (days) => Array.isArray(days) && days.length > 0 && days.every((d) => DAYS.includes(d));
  const has = (list, id) => !data || list.some((r) => r.id === id);
  const snacks = Array.isArray(plan.snacks) ? plan.snacks : [];
  const ok =
    plan.blocks.every((b) => okDays(b.days) && has(data?.dinners || [], b.id)) &&
    plan.breakfasts.every((b) => okDays(b.days) && has(data?.breakfasts || [], b.id)) &&
    snacks.every((b) => okDays(b.days) && has(data?.snacks || [], b.id));
  return ok ? { blocks: plan.blocks, breakfasts: plan.breakfasts, snacks } : null;
}
