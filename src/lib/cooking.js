import { DAYS } from "./constants.js";
import { addDays, todayIso } from "./week.js";
import { orderActive, snapshotRecipes } from "./snapshot.js";

// The week being cooked vs the week being planned.
// Orders are a week ahead, so on Sunday the planner moves on to the week after next while the coming
// week still has to be cooked. That week is kept as state.cooking = { weekOf, cfg, plan, recipes } until it ends.
// What was actually made is recorded per date in state.made = { "2026-10-26": { breakfast: "omelette" } }.

export const MEAL_GROUP = { breakfast: "breakfasts", snack: "snacks", dinner: "blocks" };
const LIB = { breakfasts: "breakfasts", snacks: "snacks", blocks: "dinners" };

const isoDiff = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
export const dayOf = (weekOf, date) => {
  const i = weekOf ? isoDiff(weekOf, date) : -1;
  return i >= 0 && i < 7 ? DAYS[i] : null;
};
export const weekOver = (weekOf, today = todayIso()) => addDays(weekOf, 6) < today;

// Leaving a week for a later one keeps it as the cooking week if it isn't over yet.
// Coming back to the cooking week makes it the main plan again.
export function changeWeek(state, data, weekOf, today = todayIso()) {
  if (weekOf === state.weekOf) return state;
  if (state.cooking?.weekOf === weekOf) {
    const { cfg, plan } = state.cooking;
    return { ...state, weekOf, cfg, plan, cooking: null };
  }
  let cooking = state.cooking && !weekOver(state.cooking.weekOf, today) ? state.cooking : null;
  if (state.plan && weekOf > state.weekOf && !weekOver(state.weekOf, today)) {
    const recipes = orderActive(state) && state.order.recipes ? state.order.recipes : snapshotRecipes(state.plan, data);
    cooking = { weekOf: state.weekOf, cfg: state.cfg, plan: state.plan, recipes };
  }
  return { ...state, weekOf, cooking };
}

// The Monday after the week on screen. Used when this week is still being cooked
// and next week has not been split off yet.
export const nextWeekOf = (weekOf) => addDays(weekOf, 7);

// Start planning the following week. The week being cooked stays in state.cooking,
// and a sent order for that week stays on state.order.
export function beginNextWeek(state, data, today = todayIso()) {
  if (!state?.weekOf || !state.plan || weekOver(state.weekOf, today) || !dayOf(state.weekOf, today)) return state;
  return changeWeek(state, data, nextWeekOf(state.weekOf), today);
}

// The week that contains `date`: a bridging "food from tonight" order covering it, the main plan or the kept cooking week.
export function weekFor(state, date = todayIso()) {
  const b = state.bridge;
  if (b?.plan && b.range && b.range.from <= date && date <= b.range.to && dayOf(b.weekOf, date))
    return { key: "bridge", weekOf: b.weekOf, cfg: b.cfg, plan: b.plan, recipes: b.order?.recipes };
  if (state.plan && dayOf(state.weekOf, date)) return { key: "main", weekOf: state.weekOf, cfg: state.cfg, plan: state.plan };
  const c = state.cooking;
  if (c?.plan && dayOf(c.weekOf, date)) return { key: "cooking", weekOf: c.weekOf, cfg: c.cfg, plan: c.plan, recipes: c.recipes };
  return null;
}

// Meals planned for one day of a week: [{ meal, group, entry, idx }].
export function mealsOn(week, day) {
  return ["breakfast", "snack", "dinner"]
    .filter((meal) => week.cfg[day]?.[meal] > 0)
    .map((meal) => {
      const group = MEAL_GROUP[meal];
      const idx = week.plan[group].findIndex((e) => e.days.includes(day));
      return idx >= 0 ? { meal, group, entry: week.plan[group][idx], idx } : null;
    })
    .filter(Boolean);
}

export const recipeIn = (data, group, id) => data[LIB[group]].find((r) => r.id === id);

const sortDays = (days) => [...days].sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b));

// "We made X instead": X takes this day and the planned meal moves to X's day, so the groceries still add up.
// Breakfasts and snacks swap single days (X's next day not yet made); dinners swap whole cooking sessions
// of the same length. Returns the new plan, or the same plan when no clean swap exists.
export function madeInstead(plan, group, day, otherId, madeDays = []) {
  const list = plan[group];
  const a = list.findIndex((e) => e.days.includes(day));
  const b = list.findIndex((e) => e.id === otherId);
  if (a < 0 || b < 0 || a === b) return plan;
  const A = list[a], B = list[b];
  let next;
  if (group === "blocks") {
    if (A.days.length !== B.days.length) return plan;
    // Same-length sessions: swap which recipe sits on which days.
    next = list.map((e, i) => (i === a ? { ...e, id: B.id } : i === b ? { ...e, id: A.id } : e));
  } else {
    const later = B.days.filter((d) => DAYS.indexOf(d) > DAYS.indexOf(day) && !madeDays.includes(d));
    const swapDay = later[0] || B.days.find((d) => !madeDays.includes(d));
    if (!swapDay) return plan;
    next = list.map((e, i) =>
      i === a ? { ...e, days: sortDays(e.days.map((d) => (d === day ? swapDay : d))) } : i === b ? { ...e, days: sortDays(e.days.map((d) => (d === swapDay ? day : d))) } : e
    );
  }
  return { ...plan, [group]: next };
}

// Apply a change to the plan of the week with this weekOf (main or cooking), or of the bridge (key "bridge").
export function updateWeekPlan(state, weekOf, fn, key = null) {
  if (key === "bridge") return state.bridge?.plan ? { ...state, bridge: { ...state.bridge, plan: fn(state.bridge.plan) } } : state;
  if (state.weekOf === weekOf && state.plan) return { ...state, plan: fn(state.plan) };
  if (state.cooking?.weekOf === weekOf) return { ...state, cooking: { ...state.cooking, plan: fn(state.cooking.plan) } };
  return state;
}

export function setMade(made = {}, date, meal, id) {
  const day = { ...(made[date] || {}) };
  if (id) day[meal] = id;
  else delete day[meal];
  const next = { ...made, [date]: day };
  if (!Object.keys(day).length) delete next[date];
  return next;
}

export function sanitizeCooking(c, today = todayIso()) {
  if (!c || typeof c !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(c.weekOf || "") || weekOver(c.weekOf, today)) return null;
  if (!c.cfg || !c.plan || !Array.isArray(c.plan.blocks) || !Array.isArray(c.plan.breakfasts)) return null;
  return { weekOf: c.weekOf, cfg: c.cfg, plan: { snacks: [], ...c.plan }, recipes: c.recipes || { dinners: [], breakfasts: [], snacks: [] } };
}

// Keep three weeks of "made" marks.
export function sanitizeMade(m, today = todayIso()) {
  if (!m || typeof m !== "object") return {};
  const from = addDays(today, -21);
  const out = {};
  for (const [date, meals] of Object.entries(m)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || !meals || typeof meals !== "object") continue;
    const day = {};
    for (const [meal, id] of Object.entries(meals)) if (MEAL_GROUP[meal] && typeof id === "string") day[meal] = id;
    if (Object.keys(day).length) out[date] = day;
  }
  return out;
}
