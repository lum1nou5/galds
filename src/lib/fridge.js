import { DAYS, ingKey } from "./constants.js";
import { addDays } from "./week.js";
import { weekFor, mealsOn, recipeIn, dayOf } from "./cooking.js";
import { withRecipes } from "./snapshot.js";

// Leftovers from a fridge photo (src/components/FridgeCard.jsx, server/fridge.js).
// state.fridge = { date, at, items: [{ n, q, u, c, seen, reserved, confidence, useSoon, note }], unmatched: [{ name, note }] }
//   seen      what Claude estimated in the photo
//   reserved  what the rest of this week's meals still need (tonight's dinner etc.)
//   q         what counts toward next week's list: seen - reserved
// A fridge check counts for a week; after that the list ignores it.

export const FRIDGE_DAYS = 7;
export const fridgeActive = (fridge, today) => !!fridge?.date && fridge.date >= addDays(today, -FRIDGE_DAYS) && fridge.date <= today;

export function fridgeStock(fridge, ing, today) {
  if (!fridgeActive(fridge, today)) return 0;
  const item = fridge.items.find((i) => i.n.toLowerCase() === String(ing.n).toLowerCase() && i.u === ing.u);
  return item ? item.q : 0;
}

// Ingredients the week being cooked still needs from today on: meals not marked made, and dinners
// whose cooking day is today or later (a batch cooked earlier in the week is already in the fridge as food).
export function reservedThisWeek(state, library, today) {
  const week = weekFor(state, today);
  if (!week || !["cooking", "bridge"].includes(week.key)) return {};
  const data = withRecipes(library, week.recipes);
  const from = DAYS.indexOf(dayOf(week.weekOf, today));
  const made = (date, meal) => !!state.made?.[date]?.[meal];
  const out = {};
  const add = (r, mult, label) =>
    r.ingredients.forEach((i) => {
      const k = ingKey(i);
      out[k] = out[k] || { n: i.n, u: i.u, q: 0, for: [] };
      out[k].q += i.q * mult;
      if (!out[k].for.includes(label)) out[k].for.push(label);
    });
  DAYS.slice(from).forEach((day, k) => {
    const date = addDays(today, k);
    mealsOn(week, day).forEach(({ meal, group, entry }) => {
      if (made(date, meal)) return;
      const r = recipeIn(data, group, entry.id);
      if (!r) return;
      const when = k === 0 ? (meal === "dinner" ? "tonight" : "today") : day;
      if (group === "blocks") {
        if (entry.days[0] !== day) return;
        const portions = r.batch && entry.days.length > 1
          ? Math.max(...entry.days.map((d) => week.cfg[d]?.dinner || 0))
          : entry.days.reduce((n, d) => n + (week.cfg[d]?.dinner || 0), 0);
        add(r, portions / 2, `${r.name} ${when}`);
      } else {
        add(r, (week.cfg[day]?.[meal] || 0) / 2, `${r.name} ${when}`);
      }
    });
  });
  return out;
}

const round = (q, u) => (["g", "ml"].includes(u) ? Math.round(q / 5) * 5 : Math.round(q * 10) / 10);

// Turn reviewed scan items into state.fridge, keeping back what this week still needs.
export function buildFridge({ items, unmatched = [], reserved = {}, today, at = new Date().toISOString() }) {
  return {
    date: today,
    at,
    items: items
      .filter((i) => i.seen > 0)
      .map((i) => {
        const keep = Math.min(i.seen, reserved[ingKey(i)]?.q || 0);
        return { ...i, reserved: round(keep, i.u), q: Math.max(0, round(i.seen - keep, i.u)) };
      }),
    unmatched,
  };
}

export function sanitizeFridge(f) {
  if (!f || typeof f !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(f.date || "") || !Array.isArray(f.items)) return null;
  const items = f.items
    .filter((i) => i && typeof i.n === "string" && typeof i.u === "string" && typeof i.c === "string" && typeof i.q === "number" && i.q >= 0)
    .map((i) => ({
      n: i.n, u: i.u, c: i.c, q: i.q,
      seen: typeof i.seen === "number" ? i.seen : i.q,
      reserved: typeof i.reserved === "number" ? i.reserved : 0,
      confidence: ["high", "medium", "low"].includes(i.confidence) ? i.confidence : "medium",
      useSoon: !!i.useSoon,
      note: typeof i.note === "string" ? i.note : "",
    }));
  const unmatched = Array.isArray(f.unmatched) ? f.unmatched.filter((u) => u && typeof u.name === "string").map((u) => ({ name: u.name, note: typeof u.note === "string" ? u.note : "" })) : [];
  return { date: f.date, at: typeof f.at === "string" ? f.at : null, items, unmatched };
}

// Ingredient names worth planning around (counted leftovers), for the planner's leftover bonus.
export const leftoverNames = (fridge, today) => (fridgeActive(fridge, today) ? fridge.items.filter((i) => i.q > 0).map((i) => i.n) : []);

// Spare from a bridging order (src/lib/bridge.js): what was left of the packs it bought, e.g. half a bag of
// carrots. state.carry = { date (pickup day), items: [{ n, u, c, q }] }. It comes off the next order's list
// like fridge leftovers, for a week.
export const carryActive = (carry, today) => !!carry?.date && carry.date >= addDays(today, -FRIDGE_DAYS) && carry.date <= addDays(today, 7);
export function carryStock(carry, ing, today) {
  if (!carryActive(carry, today)) return 0;
  return carry.items.filter((i) => i.n.toLowerCase() === String(ing.n).toLowerCase() && i.u === ing.u).reduce((s, i) => s + i.q, 0);
}
export function sanitizeCarry(c) {
  if (!c || typeof c !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(c.date || "") || !Array.isArray(c.items)) return null;
  const items = c.items.filter((i) => i && typeof i.n === "string" && typeof i.u === "string" && typeof i.c === "string" && typeof i.q === "number" && i.q > 0).map(({ n, u, c: cat, q }) => ({ n, u, c: cat, q }));
  return { date: c.date, items };
}
