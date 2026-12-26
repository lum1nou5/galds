import { DAYS } from "./constants.js";
import { dietAllows, proteinWeight } from "./diet.js";

// Pure planning logic, shared by the app, the Mac server and the CLI used by Cowork.
// All picks are weighted-random; pass `rng` for deterministic tests.

const PERISHABLE = new Set(["Produce", "Meat & poultry", "Dairy & eggs", "Bakery"]);

export const mealDays = (cfg, meal) => DAYS.filter((d) => cfg[d][meal] > 0);

export function buildBlocks(dinnerDays, { mealPrep, prepSize }) {
  if (!mealPrep) return dinnerDays.map((d) => [d]);
  const blocks = [];
  let i = 0;
  while (i < dinnerDays.length) {
    const block = [dinnerDays[i]];
    while (
      block.length < prepSize &&
      i + block.length < dinnerDays.length &&
      DAYS.indexOf(dinnerDays[i + block.length]) === DAYS.indexOf(block[block.length - 1]) + 1
    ) {
      block.push(dinnerDays[i + block.length]);
    }
    blocks.push(block);
    i += block.length;
  }
  return blocks;
}

export const dinnerPool = (dinners, filters, ratings = {}, diet) =>
  dinners.filter((r) => (!filters.vegOnly || r.veg) && (!filters.quickOnly || r.time <= 30) && ratings[r.id] !== "never" && dietAllows(r, diet));

const recentIds = (history, weeks = 2) => new Set(history.slice(-weeks).flatMap((h) => [...(h.dinners || []), ...(h.breakfasts || [])]));

const perishables = (recipe) => recipe.ingredients.filter((i) => PERISHABLE.has(i.c)).map((i) => i.n);

// Less waste, by pack: how much of each perishable the plan already needs (in the recipe's unit), so a
// candidate that fits in the rest of an open pack (the other 250 g of a 500 g chicken pack) comes up more often.
// `scale` is servings / 2 (recipes are per 2 servings), e.g. 2 for a two-day block for two people.
function track(ctx, r, scale = 1) {
  for (const i of r.ingredients) {
    if (!PERISHABLE.has(i.c)) continue;
    ctx.planned.add(i.n);
    const key = `${i.n}|${i.u}`;
    ctx.amounts.set(key, (ctx.amounts.get(key) || 0) + i.q * scale);
  }
}

// What's left in the packs already being bought for an ingredient (0 if nothing open or no pack size known).
export function openPackSpare(ctx, n, u) {
  const pack = ctx.products?.[n]?.packQty;
  const need = ctx.amounts.get(`${n}|${u}`) || 0;
  if (!pack || !need || ctx.products[n].loose) return 0;
  return Math.ceil(need / pack - 1e-9) * pack - need;
}

// Ingredients of a candidate that would use up an open pack instead of starting a new one.
export function fillsOpenPacks(r, ctx, scale = 1) {
  return r.ingredients.filter((i) => PERISHABLE.has(i.c) && i.q * scale <= openPackSpare(ctx, i.n, i.u) * 1.1 + 1e-9).map((i) => i.n);
}

// Weight for a candidate: loved x2, eaten in the last two weeks x0.25, high protein favoured (diet.highProtein),
// and (with lessWaste) +35% per perishable ingredient it shares with what's already planned, plus another +60% for
// each one that fits in a pack the plan has already opened (up to two).
function weight(r, ctx) {
  let w = proteinWeight(r, ctx.diet);
  if (ctx.ratings[r.id] === "love") w *= 2;
  if (ctx.recent.has(r.id)) w *= 0.25;
  // Recipes that use up fridge leftovers come up more often (+60% per leftover, up to three).
  if (ctx.leftovers?.size) {
    const uses = new Set(r.ingredients.filter((i) => ctx.leftovers.has(i.n)).map((i) => i.n)).size;
    w *= 1 + 0.6 * Math.min(uses, 3);
  }
  if (ctx.lessWaste && ctx.planned.size) {
    const shared = perishables(r).filter((n) => ctx.planned.has(n)).length;
    w *= 1 + 0.35 * Math.min(shared, 4);
    const fills = new Set(fillsOpenPacks(r, ctx, ctx.scale || 1)).size;
    w *= 1 + 0.6 * Math.min(fills, 2);
  }
  return w;
}

function weightedPick(list, ctx, rng) {
  const ws = list.map((r) => weight(r, ctx));
  const total = ws.reduce((a, b) => a + b, 0);
  let x = rng() * total;
  for (let i = 0; i < list.length; i++) {
    x -= ws[i];
    if (x <= 0) return list[i];
  }
  return list[list.length - 1];
}

function pickFrom(pool, used, ctx, rng, scale = 1) {
  const fresh = pool.filter((r) => !used.has(r.id));
  const list = fresh.length ? fresh : pool;
  if (!list.length) return null;
  ctx.scale = scale;
  const pick = weightedPick(list, ctx, rng);
  used.add(pick.id);
  track(ctx, pick, scale);
  return pick;
}

// Servings / 2 for a dinner block (recipes are per 2 servings); two people a day when there's no day config.
// A multi-day block is one batch cook, so it scales by the largest day rather than by every day.
const blockScale = (days, cfg) => {
  if (days.length > 1) return Math.max(...days.map((d) => cfg?.[d]?.dinner ?? 2)) / 2;
  return (cfg?.[days[0]]?.dinner ?? 2) / 2;
};

const ctxFor = ({ ratings = {}, history = [], filters, diet, leftovers = [], products = {} }) => ({
  ratings,
  diet,
  leftovers: new Set(leftovers),
  recent: recentIds(history),
  lessWaste: !!filters.lessWaste,
  planned: new Set(),
  amounts: new Map(),
  products,
  scale: 1,
});

function batchPool(data, filters, ratings, diet) {
  const pool = dinnerPool(data.dinners, filters, ratings, diet).filter((r) => r.batch);
  return pool.length ? pool : data.dinners.filter((r) => r.batch && (!filters.vegOnly || r.veg) && ratings[r.id] !== "never" && dietAllows(r, diet));
}

const isVeg = (data, id) => !!data.dinners.find((r) => r.id === id)?.veg;
const vegDays = (blocks, data) => blocks.reduce((n, b) => n + (isVeg(data, b.id) ? b.days.length : 0), 0);

export function planDinners({ cfg, filters, data, ratings = {}, history = [], locks = {}, diet, rng = Math.random, ctx }) {
  ctx = ctx || ctxFor({ ratings, history, filters, diet, products: data.products });
  const pool = dinnerPool(data.dinners, filters, ratings, diet);
  const batch = batchPool(data, filters, ratings, diet);
  const used = new Set();
  const blocks = buildBlocks(mealDays(cfg, "dinner"), filters);
  const locked = (days) => {
    const id = days.map((d) => locks[d]).find((id) => id && data.dinners.some((r) => r.id === id));
    return id ? data.dinners.find((r) => r.id === id) : null;
  };
  // Locked meals first, so the rest can be chosen around them.
  const picks = blocks.map((days) => {
    const r = locked(days);
    if (r) {
      used.add(r.id);
      track(ctx, r, blockScale(days, cfg));
    }
    return r;
  });
  const entries = blocks
    .map((days, i) => {
      const r = picks[i] || pickFrom(days.length > 1 ? batch : pool, used, ctx, rng, blockScale(days, cfg));
      return r ? { days, id: r.id, fixed: !!picks[i] } : null;
    })
    .filter(Boolean);

  // At least diet.minVeg vegetarian dinner days: turn unlocked meat dinners vegetarian, best-fitting block first.
  const need = Math.min(diet?.minVeg || 0, entries.reduce((n, e) => n + e.days.length, 0));
  let have = vegDays(entries, data);
  while (have < need) {
    const short = need - have;
    const cands = entries.filter((e) => !e.fixed && !isVeg(data, e.id));
    if (!cands.length) break;
    const fit = cands.filter((e) => e.days.length <= short).sort((a, b) => b.days.length - a.days.length)[0] || cands.sort((a, b) => a.days.length - b.days.length)[0];
    const veg = (fit.days.length > 1 ? batch : pool).filter((r) => r.veg);
    const fresh = veg.filter((r) => !used.has(r.id));
    const list = fresh.length ? fresh : veg;
    fit.fixed = true;
    if (!list.length) continue;
    const pick = weightedPick(list, ctx, rng);
    used.add(pick.id);
    fit.id = pick.id;
    have += fit.days.length;
  }
  return entries.map(({ days, id }) => ({ days, id }));
}

function planGroup(list, days, count, ctx, rng) {
  if (!days.length || !list.length) return [];
  const used = new Set();
  const chosen = [];
  for (let i = 0; i < Math.min(count, list.length); i++) chosen.push(pickFrom(list, used, ctx, rng));
  const assigned = chosen.map(() => []);
  days.forEach((d, i) => assigned[i % chosen.length].push(d));
  return chosen.map((r, i) => ({ id: r.id, days: assigned[i] }));
}

// Breakfasts are shared; commute snacks are the pilot's own, so his "mineOnly" items are fine there.
const breakfastPool = (data, ratings, diet) => data.breakfasts.filter((r) => ratings[r.id] !== "never" && dietAllows(r, diet));
const snackPool = (data, ratings, diet) => (data.snacks || []).filter((r) => ratings[r.id] !== "never" && dietAllows(r, diet, { shared: false }));

export function planWeek({ cfg, filters, data, ratings = {}, history = [], locks = {}, diet, leftovers = [], rng = Math.random }) {
  const ctx = ctxFor({ ratings, history, filters, diet, leftovers, products: data.products });
  const blocks = planDinners({ cfg, filters, data, ratings, history, locks, diet, rng, ctx });
  const bfDays = mealDays(cfg, "breakfast");
  const bfCount = bfDays.length <= 2 ? 1 : bfDays.length <= 4 ? 2 : 3;
  const breakfasts = planGroup(breakfastPool(data, ratings, diet), bfDays, bfCount, ctx, rng);
  const snacks = planGroup(snackPool(data, ratings, diet), mealDays(cfg, "snack"), 1, ctx, rng);
  return { blocks, breakfasts, snacks };
}

// Swap one entry in a plan group ("blocks" | "breakfasts" | "snacks") for a different recipe.
// skip: recipes already shown in this slot by earlier swaps, so tapping Swap goes through every option
// before any comes back (once all have been shown it starts over).
export function swapInPlan({ plan, group, idx, filters, data, ratings = {}, history = [], diet, leftovers = [], skip = [], cfg = null, rng = Math.random }) {
  const entry = plan[group][idx];
  const usedIds = plan[group].map((b) => b.id);
  let pool;
  if (group === "blocks") {
    const multi = entry.days.length > 1;
    pool = (multi ? batchPool(data, filters, ratings, diet) : dinnerPool(data.dinners, filters, ratings, diet)).filter((r) => r.id !== entry.id);
    // Swapping a vegetarian dinner keeps the week at the minimum number of vegetarian days
    // (scaled down for a plan shorter than a week, e.g. a Thu–Sun food-from-tonight order).
    const totalDays = plan.blocks.reduce((n, b) => n + b.days.length, 0);
    const need = Math.min(Math.round(((diet?.minVeg || 0) * Math.min(totalDays, 7)) / 7), totalDays);
    if (isVeg(data, entry.id) && vegDays(plan.blocks, data) - entry.days.length < need) pool = pool.filter((r) => r.veg);
  } else {
    pool = (group === "breakfasts" ? breakfastPool(data, ratings, diet) : snackPool(data, ratings, diet)).filter((r) => r.id !== entry.id);
  }
  const unused = pool.filter((r) => !usedIds.includes(r.id));
  const fresh = unused.filter((r) => !skip.includes(r.id));
  const list = fresh.length ? fresh : unused.length ? unused : pool;
  if (!list.length) return plan;
  const ctx = ctxFor({ ratings, history, filters, diet, leftovers, products: data.products });
  const lib = group === "blocks" ? data.dinners : group === "breakfasts" ? data.breakfasts : data.snacks;
  plan[group].forEach((b, i) => {
    if (i === idx) return;
    const r = lib.find((x) => x.id === b.id);
    if (r) track(ctx, r, group === "blocks" ? blockScale(b.days, cfg) : 1);
  });
  ctx.scale = group === "blocks" ? blockScale(entry.days, cfg) : 1;
  const pick = weightedPick(list, ctx, rng);
  return { ...plan, [group]: plan[group].map((b, i) => (i === idx ? { ...b, id: pick.id } : b)) };
}

// True when the day settings no longer match the days the plan covers (so it needs planning again).
export const planIsStale = (plan, cfg) => {
  if (!plan) return false;
  const covered = (group, meal) => {
    const planDays = plan[group].flatMap((b) => b.days).sort().join();
    return planDays === mealDays(cfg, meal).sort().join();
  };
  return !(covered("blocks", "dinner") && covered("breakfasts", "breakfast") && covered("snacks", "snack"));
};
