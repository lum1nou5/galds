import { DAYS } from "./constants.js";
import { defaultWeekOf } from "./week.js";
import { DEFAULT_DIET, sanitizeDiet } from "./diet.js";
import { weekData } from "./snapshot.js";
import { sanitizeCooking, sanitizeMade } from "./cooking.js";
import { sanitizeFridge } from "./fridge.js";
import { sanitizeTweaks } from "./tweaks.js";

// The whole app state is one JSON document. It lives on the Mac server (state/galds.json)
// and is mirrored in the browser's localStorage so the app also works without the server.
export const DEFAULT_STAPLES = ["Flour", "Sugar", "Honey"];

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
  filters: { vegOnly: false, quickOnly: false, mealPrep: false, prepSize: 2, lessWaste: true },
  plan: null, // { blocks: [{days, id}], breakfasts: [{id, days}], snacks: [{id, days}] }
  locks: {}, // day -> dinner id kept by "Plan again"
  have: {}, // ingredient key -> true (have it, skip) / false (buy even if the pantry says we have it)
  settings: { household: 2, staples: DEFAULT_STAPLES, budget: null, dinnerCutoff: "20:00", earlyCheckin: "07:00", pickupEarliest: "12:00", pickupFrom: "14:00", pickupTo: "18:00", diet: DEFAULT_DIET, assistant: { via: "claude", email: "" } },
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
});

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
    // Who fills the Rimi cart on Send: Claude on the Mac, or an email to your shopping assistant.
    if (st.assistant && typeof st.assistant === "object") {
      const email = typeof st.assistant.email === "string" ? st.assistant.email.trim().slice(0, 120) : "";
      s.settings.assistant = { via: st.assistant.via === "email" && email ? "email" : "claude", email };
    }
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
  if (obj(stored.pickup) && typeof stored.pickup.date === "string") s.pickup = stored.pickup;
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
  return s;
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
