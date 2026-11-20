// Household dietary preferences (settings.diet), applied by the planner and the shopping list.
//   avoid       ingredient terms never used in any meal, e.g. "pork", "chicken thighs"
//   mineOnly    terms only the pilot eats ("banana", "prosciutto"): allowed in his commute snacks,
//               kept out of shared dinners and breakfasts
//   minVeg      at least this many vegetarian dinner days a week
//   highProtein favour recipes with more protein per serving
//   extras      items added to the list every week for the pilot, e.g. { n: "Prosciutto", q: 80, u: "g", c: "Meat & poultry", on: true }
//               skipAway: true leaves it out in weeks with LAYOVER_NIGHTS or more nights away on layovers
// Fish and seafood are a separate hard rule (src/lib/validate.js), not a preference.

export const LAYOVER_NIGHTS = 3;
export const awayNights = (cfg) => Object.values(cfg || {}).filter((c) => c?.away).length;
export const extraApplies = (e, cfg) => e.on && !(e.skipAway && awayNights(cfg) >= LAYOVER_NIGHTS);

export const DEFAULT_DIET = { avoid: [], mineOnly: [], minVeg: 0, highProtein: false, extras: [] };

// Words of a name, lower-case, with a plural "s" dropped, so "Chicken thighs" ~ "chicken thigh".
const words = (s) =>
  String(s)
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));

// A term matches an ingredient when all of its words appear in the ingredient's name.
export const termMatches = (term, name) => {
  const t = words(term);
  const n = new Set(words(name));
  return t.length > 0 && t.every((w) => n.has(w));
};

const hits = (recipe, terms = []) => recipe.ingredients.filter((i) => terms.some((t) => termMatches(t, i.n)));

// Can this recipe be planned? Shared meals (dinners, breakfasts) also exclude the pilot-only items.
export const dietAllows = (recipe, diet, { shared = true } = {}) => {
  if (!diet) return true;
  if (hits(recipe, diet.avoid).length) return false;
  if (shared && hits(recipe, diet.mineOnly).length) return false;
  return true;
};

// Why a recipe is left out, for the Settings summary.
export const dietBlockers = (recipe, diet, opts) =>
  dietAllows(recipe, diet, opts) ? [] : [...hits(recipe, diet.avoid), ...(opts?.shared === false ? [] : hits(recipe, diet.mineOnly))].map((i) => i.n);

export const proteinGrams = (recipe) => {
  const m = /(\d+)/.exec(recipe?.protein || "");
  return m ? Number(m[1]) : null;
};

// Planner weight for protein: dinners ≥30 g and breakfasts ≥25 g are strongly favoured; low-protein ones
// stay possible (variety) but are picked rarely.
export const proteinWeight = (recipe, diet) => {
  if (!diet?.highProtein) return 1;
  const g = proteinGrams(recipe);
  if (g === null) return 1;
  const [high, mid] = recipe.veg !== undefined ? [30, 23] : [25, 21];
  return g >= high ? 2 : g >= mid ? 0.6 : 0.15;
};

export function sanitizeDiet(d) {
  const out = { ...DEFAULT_DIET };
  if (!d || typeof d !== "object") return out;
  const terms = (list) => (Array.isArray(list) ? [...new Set(list.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()))] : []);
  out.avoid = terms(d.avoid);
  out.mineOnly = terms(d.mineOnly);
  out.minVeg = Number.isInteger(d.minVeg) ? Math.max(0, Math.min(7, d.minVeg)) : 0;
  out.highProtein = d.highProtein === true;
  out.extras = Array.isArray(d.extras)
    ? d.extras.filter((e) => e && typeof e.n === "string" && typeof e.q === "number" && e.q > 0 && typeof e.u === "string" && typeof e.c === "string").map((e) => ({ n: e.n, q: e.q, u: e.u, c: e.c, on: e.on !== false, ...(e.skipAway ? { skipAway: true } : {}) }))
    : [];
  return out;
}
