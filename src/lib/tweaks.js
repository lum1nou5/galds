import { ingKey } from "./constants.js";
import { dietAllows } from "./diet.js";

// Your own version of a recipe: amounts changed with − / + and ingredients swapped for ones you prefer.
// state.tweaks = { [recipeId]: { [original ingKey]: { q?: number, to?: { n, u, c }, off?: true }, "+": [{ n, q, u, c }] } }
//   q    amount per 2 servings (like the recipe data)
//   to   replacement ingredient (amount carries over: same unit)
//   off  removed from the recipe
//   "+"  your own extra ingredients, appended to the recipe
// Tweaks apply to every future plan; an order keeps the recipes as they were when it was sent.

const LIBS = ["dinners", "breakfasts", "snacks"];
export const ADDED = "+";

export function applyTweaks(data, tweaks) {
  if (!data || !tweaks || !Object.keys(tweaks).length) return data;
  const tune = (r) => {
    const t = tweaks[r.id];
    if (!t) return r;
    const ingredients = r.ingredients
      .map((i) => {
        const x = t[ingKey(i)];
        if (!x) return i;
        if (x.off) return null;
        return { ...i, ...(x.to || {}), q: typeof x.q === "number" ? x.q : i.q };
      })
      .filter(Boolean)
      .concat((t[ADDED] || []).filter((a) => a.q > 0));
    return { ...r, ingredients, tweaked: true };
  };
  const out = { ...data };
  LIBS.forEach((lib) => (out[lib] = (data[lib] || []).map(tune)));
  return out;
}

// − / + step on the amount shown (already scaled to the day's portions).
export function stepFor(q, u) {
  if (u === "g" || u === "ml") return q >= 400 ? 50 : q >= 100 ? 25 : q >= 30 ? 10 : 5;
  if (u === "tbsp" || u === "tsp") return q > 2 ? 1 : 0.5;
  return 1;
}

const round = (q, u) => (u === "g" || u === "ml" ? Math.round(q) : Math.round(q * 4) / 4);

// New amount per 2 servings after a − / + on the shown amount (`mult` = portions / 2).
export function stepped(shown, u, dir, mult) {
  const step = stepFor(dir < 0 ? shown - 0.001 : shown, u);
  const next = Math.max(0, Math.round((shown + dir * step) / step) * step);
  return round(next / (mult || 1), u);
}

// Update one ingredient's tweak; dropping back to the recipe's own amount and name clears it.
export function setTweak(tweaks = {}, recipe, original, patch) {
  const key = ingKey(original);
  const cur = { ...(tweaks[recipe.id]?.[key] || {}), ...patch };
  if (cur.to && cur.to.n === original.n) delete cur.to;
  if (typeof cur.q === "number" && cur.q === original.q) delete cur.q;
  if (!cur.off) delete cur.off;
  const forRecipe = { ...(tweaks[recipe.id] || {}) };
  if (Object.keys(cur).length) forRecipe[key] = cur;
  else delete forRecipe[key];
  const next = { ...tweaks };
  if (Object.keys(forRecipe).length) next[recipe.id] = forRecipe;
  else delete next[recipe.id];
  return next;
}

// Your own extra ingredients for a recipe ("+" at the bottom of the list).
function setAdded(tweaks = {}, recipe, list) {
  const forRecipe = { ...(tweaks[recipe.id] || {}) };
  if (list.length) forRecipe[ADDED] = list;
  else delete forRecipe[ADDED];
  const next = { ...tweaks };
  if (Object.keys(forRecipe).length) next[recipe.id] = forRecipe;
  else delete next[recipe.id];
  return next;
}
export const addedOf = (tweaks, recipe) => tweaks?.[recipe.id]?.[ADDED] || [];
export const addIngredient = (tweaks, recipe, ing) => setAdded(tweaks, recipe, [...addedOf(tweaks, recipe), ing]);
export const updateAdded = (tweaks, recipe, idx, patch) => setAdded(tweaks, recipe, addedOf(tweaks, recipe).map((a, i) => (i === idx ? { ...a, ...patch } : a)));
export const removeAdded = (tweaks, recipe, idx) => setAdded(tweaks, recipe, addedOf(tweaks, recipe).filter((_, i) => i !== idx));

export const resetTweak = (tweaks, recipe, original) => setTweak(tweaks, recipe, original, { q: original.q, to: { n: original.n }, off: false });

// Ingredients that could stand in for `ing`: same unit and category (so the amount still makes sense),
// allowed by the diet, most used first.
export function alternativesFor(ing, data, diet, { shared = true } = {}) {
  const seen = new Map();
  LIBS.forEach((lib) =>
    (data[lib] || []).forEach((r) =>
      r.ingredients.forEach((i) => {
        if (i.n === ing.n || i.u !== ing.u || i.c !== ing.c) return;
        const k = seen.get(i.n) || { n: i.n, u: i.u, c: i.c, uses: 0 };
        k.uses++;
        seen.set(i.n, k);
      })
    )
  );
  return [...seen.values()]
    .filter((a) => dietAllows({ ingredients: [a] }, diet, { shared }))
    .sort((a, b) => b.uses - a.uses || a.n.localeCompare(b.n))
    .map(({ uses, ...a }) => a);
}

export function sanitizeTweaks(t) {
  if (!t || typeof t !== "object") return {};
  const out = {};
  for (const [id, ings] of Object.entries(t)) {
    if (!ings || typeof ings !== "object") continue;
    const clean = {};
    for (const [key, x] of Object.entries(ings)) {
      if (key === ADDED) {
        const list = Array.isArray(x)
          ? x.filter((a) => a && typeof a.n === "string" && a.n.trim() && typeof a.q === "number" && a.q > 0 && typeof a.u === "string" && typeof a.c === "string").map((a) => ({ n: a.n.trim(), q: a.q, u: a.u, c: a.c }))
          : [];
        if (list.length) clean[ADDED] = list;
        continue;
      }
      if (!x || typeof x !== "object") continue;
      const v = {};
      if (typeof x.q === "number" && x.q >= 0) v.q = x.q;
      if (x.to && typeof x.to.n === "string" && x.to.n.trim() && typeof x.to.u === "string" && typeof x.to.c === "string") v.to = { n: x.to.n.trim(), u: x.to.u, c: x.to.c };
      if (x.off === true) v.off = true;
      if (Object.keys(v).length) clean[key] = v;
    }
    if (Object.keys(clean).length) out[id] = clean;
  }
  return out;
}
