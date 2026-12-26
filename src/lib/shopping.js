import { CAT_ORDER, DAYS, fmtQty, ingKey } from "./constants.js";
import { addDays } from "./week.js";
import { pickupAdvice } from "./pickup.js";
import { fridgeStock, carryStock } from "./fridge.js";
import { extraApplies } from "./diet.js";

// Shopping maths shared by the app, the Mac server and the Cowork CLI.
// Recipe quantities are per 2 servings, so each meal scales by (people that day) / 2.

const MEAL_OF = { blocks: "dinner", breakfasts: "breakfast", snacks: "snack" };
const LIB_OF = { blocks: "dinners", breakfasts: "breakfasts", snacks: "snacks" };

export const portions = (days, cfg, meal) => days.reduce((s, d) => s + cfg[d][meal], 0);
export const multFor = (days, cfg, meal) => portions(days, cfg, meal) / 2;

// A batch dinner is cooked once and eaten across its days. Buy that recipe once, scaled by the
// largest day's people. Other meals still scale by people / 2 for each day.
export function mealMult(entry, cfg, meal, recipe) {
  if (meal === "dinner" && recipe?.batch && entry.days.length > 1) {
    return Math.max(...entry.days.map((d) => cfg[d]?.dinner || 0)) / 2;
  }
  return multFor(entry.days, cfg, meal);
}

export function mealPortions(entry, cfg, meal, recipe) {
  if (meal === "dinner" && recipe?.batch && entry.days.length > 1) {
    return Math.max(...entry.days.map((d) => cfg[d]?.dinner || 0));
  }
  return portions(entry.days, cfg, meal);
}

// Product map spelling when a name differs only by case ("fresh parsley" → "Fresh parsley").
export function canonicalName(n, products = {}) {
  const raw = String(n ?? "").trim();
  if (products[raw]) return raw;
  const hit = Object.keys(products).find((k) => k.toLowerCase() === raw.toLowerCase());
  return hit || raw;
}

const canonIng = (ing, products) => {
  const n = canonicalName(ing.n, products);
  return n === ing.n ? ing : { ...ing, n };
};

// Same name and unit merge even when the spelling's case differs. A different unit stays its own row.
function mergeAgg(agg, ing, mult, products) {
  const item = canonIng(ing, products);
  const key = ingKey(item);
  const row = agg.find((i) => i.key.toLowerCase() === key.toLowerCase());
  if (!row) agg.push({ ...item, q: (item.q || 0) * (mult ?? 1), key });
  else row.q += (ing.q || 0) * (mult ?? 1);
  return agg;
}

export function aggregate(plan, cfg, data) {
  const products = data?.products || {};
  const agg = [];
  for (const group of ["blocks", "breakfasts", "snacks"]) {
    (plan[group] || []).forEach((b) => {
      const r = (data[LIB_OF[group]] || []).find((x) => x.id === b.id);
      if (!r) return;
      const mult = mealMult(b, cfg, MEAL_OF[group], r);
      r.ingredients.forEach((ing) => mergeAgg(agg, ing, mult, products));
    });
  }
  return agg.filter((i) => i.q > 0);
}

// Grams and millilitres stay exact; countable units (pcs, bunch, cloves, tsp, ...) round up to whole ones.
const EXACT_UNITS = new Set(["g", "ml"]);
export const roundNeed = (q, u) => (EXACT_UNITS.has(u) ? Math.round(q * 10) / 10 : Math.ceil(q - 1e-9));

const baseName = (n) => n.replace(/\s*\(.*?\)\s*/g, " ").trim().toLowerCase();
export const isStaple = (n, staples) => staples.some((s) => baseName(s) === baseName(n));

const weeksBetween = (fromIso, toIso) => (new Date(`${toIso}T12:00:00Z`) - new Date(`${fromIso}T12:00:00Z`)) / (7 * 864e5);

// Pantry stock for an ingredient, if it is still within its shelf life. qty null = "plenty".
const pantryEntry = (pantry, n) => pantry[n] || Object.entries(pantry).find(([k]) => k.toLowerCase() === String(n).toLowerCase())?.[1];

export function pantryStock(n, pantry, products, today) {
  const entry = pantryEntry(pantry, n);
  const product = products[n] || productByName(products, n);
  const lasts = product?.lastsWeeks || 0;
  if (!entry || !lasts || weeksBetween(entry.at, today) >= lasts) return undefined;
  return entry.qty;
}

// One row per ingredient with everything the UI, the exports and the Rimi skill need.
// Weekly extras from the diet settings (the pilot's prosciutto, apples every week…), merged into the list.
function withExtras(items, settings, cfg, products) {
  const out = items.map((i) => ({ ...i }));
  (settings.diet?.extras || []).filter((e) => extraApplies(e, cfg)).forEach((e) => {
    const item = canonIng(e, products);
    const key = ingKey(item);
    const row = out.find((i) => i.key.toLowerCase() === key.toLowerCase());
    if (row) {
      row.q += e.q;
      row.extraQ = (row.extraQ || 0) + e.q;
    } else out.push({ n: item.n, q: e.q, u: e.u, c: e.c, key, extra: true });
  });
  return out;
}

const DAILY_COTTAGE = "Cottage cheese 0.5% (biezpiens)";
const GENERIC_COTTAGE = /^cottage cheese(?:\s*\(biezpiens\))?$/i;

// Daily cottage cheese is the 0.5% one. A leftover generic name must not land on the 9% pancake mapping.
function withDailyCottageCheese(items, products) {
  const product = products[DAILY_COTTAGE];
  if (!product) return items;
  const out = [];
  for (const ing of items) {
    const item = GENERIC_COTTAGE.test(String(ing.n || "").trim()) ? { ...ing, n: DAILY_COTTAGE, key: ingKey({ ...ing, n: DAILY_COTTAGE }) } : ing;
    const row = out.find((i) => i.key.toLowerCase() === item.key.toLowerCase());
    if (!row) out.push({ ...item });
    else row.q += item.q || 0;
  }
  if (!out.some((i) => i.n === DAILY_COTTAGE)) {
    // Receipts usually show one 180 g pack of 0.5% even when no daily recipe is planned.
    const q = product.packQty || 180;
    out.push({ n: DAILY_COTTAGE, q, u: "g", c: "Dairy & eggs", key: `${DAILY_COTTAGE}__g`, extra: true });
  }
  return out;
}

// One-off additions to this week's order (usual buys from the receipts, state.adds), merged like the extras.
// Something no recipe knows keeps the receipt's product name and last price (`p`, `price`).
function withAdds(items, adds, products) {
  const out = items;
  (adds || []).forEach((a) => {
    const item = canonIng(a, products);
    const key = ingKey(item);
    const row = out.find((i) => i.key.toLowerCase() === key.toLowerCase());
    if (row) {
      row.q += a.q;
      row.addedQ = (row.addedQ || 0) + a.q;
    } else out.push({ n: item.n, q: a.q, u: a.u, c: a.c, key, added: true, ...(a.p ? { p: a.p, price: a.price } : {}) });
  });
  return out;
}

const addedProduct = (ing) =>
  ing.p ? { product: ing.p, lv: ing.n, ...(typeof ing.price === "number" ? { price: ing.price } : {}), ...(ing.u === "pcs" ? { packQty: 1 } : { loose: true }) } : null;

// A tick stored as "fresh parsley__stalks" still applies to "Fresh parsley__stalks".
const haveFlag = (have, key) => {
  if (have[key] !== undefined) return have[key];
  const want = key.toLowerCase();
  const found = Object.keys(have).find((k) => k.toLowerCase() === want);
  return found === undefined ? undefined : have[found];
};

// Product for a name typed differently (a recipe edit's "fresh parsley" is still "Fresh parsley").
const productByName = (products, n) => {
  const k = Object.keys(products).find((x) => x.toLowerCase() === String(n).trim().toLowerCase());
  return k ? products[k] : null;
};

export function shoppingRows({ plan, cfg, data, state, today }) {
  const { settings, have = {}, pantry = {} } = state;
  const products = data.products || {};
  return withAdds(withDailyCottageCheese(withExtras(aggregate(plan, cfg, data), settings, cfg, products), products), state.adds?.[state.weekOf], products).map((ing) => {
    const need = roundNeed(ing.q, ing.u);
    const product = products[ing.n] || productByName(products, ing.n) || addedProduct(ing);
    const row = { ...ing, need, buy: need, product, staple: false, have: false, haveReason: null, pantryQty: undefined, fridgeQty: undefined };
    const ticked = haveFlag(have, ing.key);
    if (isStaple(ing.n, settings.staples)) return { ...row, staple: true, buy: 0 };
    if (ticked === true) return { ...row, have: true, haveReason: "ticked", buy: 0 };
    if (ticked !== false) {
      const stock = pantryStock(ing.n, pantry, products, today);
      if (stock === null || (stock !== undefined && stock >= ing.q)) return { ...row, have: true, haveReason: "pantry", pantryQty: stock, buy: 0 };
      // Leftovers from the last fridge photo count on top of pantry stock.
      // So do the spare packs from a bridging order picked up this week (state.carry).
      const fridge = fridgeStock(state.fridge, ing, today) + carryStock(state.carry, ing, today);
      const total = (stock > 0 ? stock : 0) + fridge;
      if (fridge > 0 && total >= ing.q) return { ...row, have: true, haveReason: "fridge", pantryQty: stock, fridgeQty: fridge, buy: 0 };
      if (total > 0) {
        row.buy = roundNeed(ing.q - total, ing.u);
        row.pantryQty = stock;
        if (fridge > 0) row.fridgeQty = fridge;
      }
    }
    // Loose produce counted in pieces: the weight to aim for in Rimi, from a realistic weight per piece.
    if (product?.loose && product.pieceKg && ing.u === "pcs" && row.buy > 0) row.targetKg = Math.round(row.buy * product.pieceKg * 100) / 100;
    if (product?.packQty) {
      row.packs = Math.ceil(row.buy / product.packQty - 1e-9);
      // At most two packs of beef in one order. Other meats are unchanged.
      if (/^beef\b/i.test(ing.n) && row.packs > 2) {
        row.packs = 2;
        row.buy = Math.min(row.buy, 2 * product.packQty);
      }
      row.leftover = Math.round((row.packs * product.packQty - row.buy) * 10) / 10;
      if (typeof product.price === "number") row.cost = row.packs * product.price;
    } else if (typeof product?.price === "number") {
      // No comparable pack size (loose produce, spoon amounts): assume one pack, or the amount paid last time.
      row.cost = product.price;
      row.costApprox = true;
    }
    return row;
  });
}

export const toBuy = (rows) => rows.filter((r) => !r.staple && !r.have && r.buy > 0);

// Rows worth a glance: no price yet, a leftover only partly covers them, or the same name in two units.
export function listExceptions(rows, { limit = 5 } = {}) {
  const buy = toBuy(rows);
  const counts = {};
  buy.forEach((r) => {
    const k = r.n.toLowerCase();
    counts[k] = (counts[k] || 0) + 1;
  });
  const flagged = buy.filter((r) => typeof r.product?.price !== "number" || r.fridgeQty > 0 || counts[r.n.toLowerCase()] > 1);
  return { rows: flagged.slice(0, limit), more: Math.max(0, flagged.length - limit) };
}

export function groupRows(rows) {
  const grouped = {};
  rows.forEach((r) => (grouped[r.c] = grouped[r.c] || []).push(r));
  Object.values(grouped).forEach((arr) => arr.sort((a, b) => a.n.localeCompare(b.n)));
  return grouped;
}

// Rimi Drive picking fee per order.
export const PICKING_FEE = 1.99;
// Typical price of one item per category, from the first real Rimi cart (Oct 2026). Used only for
// items with no known price yet, so the estimate never silently counts them as free.
export const TYPICAL_ITEM_PRICE = { Produce: 1.6, "Meat & poultry": 5.2, "Dairy & eggs": 1.9, Bakery: 1.6, Frozen: 2.5, Pantry: 1.9 };

export function costSummary(rows) {
  const buy = toBuy(rows);
  let total = PICKING_FEE;
  let exact = 0;
  let approx = 0;
  let guessed = 0;
  buy.forEach((r) => {
    if (typeof r.cost === "number") {
      total += r.cost;
      r.costApprox ? approx++ : exact++;
    } else {
      total += TYPICAL_ITEM_PRICE[r.c] ?? 1.9;
      guessed++;
    }
  });
  return { total: Math.round(total * 100) / 100, items: buy.length, exact, approx, guessed, fee: PICKING_FEE, priced: exact + approx };
}

// Approximate cost of one recipe for 2 servings, from known Rimi pack prices.
export function recipeCost(recipe, products) {
  let total = 0;
  let known = 0;
  recipe.ingredients.forEach((i) => {
    const p = products[i.n];
    if (p?.packQty && typeof p.price === "number") {
      total += (i.q / p.packQty) * p.price;
      known++;
    }
  });
  return { total, known, of: recipe.ingredients.length };
}

const dayCount = (group) => group.reduce((s, b) => s + b.days.length, 0);

// rimi-list.txt — this format is read by the Cowork Rimi skill and must stay byte-for-byte identical.
export function buildListText({ plan, cfg, rows }) {
  const totalDinnerPortions = plan.blocks.reduce((s, b) => s + portions(b.days, cfg, "dinner"), 0);
  const totalBfPortions = plan.breakfasts.reduce((s, b) => s + portions(b.days, cfg, "breakfast"), 0);
  const shoppingList = groupRows(toBuy(rows));
  const lines = [
    `Rimi list — ${dayCount(plan.blocks)} dinner days (${plan.blocks.length} cooking sessions, ${totalDinnerPortions} portions)` +
      (plan.breakfasts.length ? `, ${dayCount(plan.breakfasts)} breakfast days (${totalBfPortions} portions)` : ""),
    "Portions vary by day — quantities already account for it.",
    "",
  ];
  CAT_ORDER.filter((c) => shoppingList[c]).forEach((c) => {
    lines.push(c.toUpperCase());
    shoppingList[c].forEach((i) => lines.push(`• ${i.n} — ${fmtQty(i.buy)} ${i.u}`));
    lines.push("");
  });
  lines.push("Staples like salt, pepper and oil are assumed at home.");
  return lines.join("\n");
}

// rimi-list.json — structured sidecar for the Rimi skill: search terms, known products and pack counts.
export function buildListJson({ plan, cfg, rows, data, weekOf, today, pickup = null, pickupDate = null, range = null }) {
  const name = (lib, id) => data[lib].find((r) => r.id === id)?.name;
  // Regular orders are picked up the Sunday before their week; a "food from tonight" order sets its own day.
  const day = pickupDate || addDays(weekOf, -1);
  return {
    version: 1,
    weekOf,
    // The dates this order feeds (a regular week: Mon–Sun; a bridging order: e.g. Thu–Sun).
    range: range || { from: weekOf, to: addDays(weekOf, 6) },
    generatedAt: new Date().toISOString(),
    pickupDate: day,
    // Rimi Drive slot to suggest (never reserve — Rimi holds a slot only 45 min): status "book" = earliest
    // available slot starting at/after `from`, ending by `to`, not overlapping `busy`; "manual" = no suggestion (see `reason`).
    pickup: pickup && pickup.date === day ? pickup : { date: day, status: "manual", reason: "no calendar sync for this week" },
    menu: {
      dinners: plan.blocks.map((b) => ({ days: b.days, recipe: name("dinners", b.id), portions: portions(b.days, cfg, "dinner") })),
      breakfasts: plan.breakfasts.map((b) => ({ days: b.days, recipe: name("breakfasts", b.id), portions: portions(b.days, cfg, "breakfast") })),
      snacks: (plan.snacks || []).map((b) => ({ days: b.days, recipe: name("snacks", b.id), portions: portions(b.days, cfg, "snack") })),
    },
    items: CAT_ORDER.flatMap((c) =>
      (groupRows(toBuy(rows))[c] || []).map((r) => ({
        name: r.n,
        category: r.c,
        need: { qty: r.buy, unit: r.u },
        search: r.product?.lv || null,
        product: r.product?.product || null,
        packLabel: r.product?.packLabel || null,
        packs: r.packs ?? null,
        price: r.product?.price ?? null,
        loose: !!r.product?.loose,
        minKg: r.product?.minKg ?? null,
        targetKg: r.targetKg ?? null,
        note: r.product?.note || null,
        preferred: r.product?.preferred || null,
        favourites: r.product?.favourites || null,
        variety: r.product?.variety ? Math.ceil(r.buy) : null,
        extra: !!r.extra,
        added: !!(r.added || r.addedQ),
        inFridge: r.fridgeQty ?? null,
      }))
    ),
    skipped: {
      staples: rows.filter((r) => r.staple).map((r) => r.n),
      haveAtHome: rows.filter((r) => r.have).map((r) => ({ name: r.n, why: r.haveReason })),
    },
    estimate: costSummary(rows),
    today,
  };
}

// Pantry after an order: long-life items bought this week are remembered with what's left over,
// and stock used from the pantry is subtracted.
export function pantryAfterOrder({ rows, pantry, products, today }) {
  const next = { ...pantry };
  rows.forEach((r) => {
    const p = products[r.n];
    if (r.staple || !p?.lastsWeeks) return;
    if (r.haveReason === "pantry" || r.haveReason === "fridge") {
      // Covered at home: the pantry gives what the fridge leftovers don't.
      const fromPantry = Math.max(0, r.q - (r.fridgeQty || 0));
      if (typeof next[r.n]?.qty === "number") next[r.n] = { ...next[r.n], qty: Math.max(0, next[r.n].qty - fromPantry) };
      return;
    }
    if (r.have || r.buy <= 0) return;
    // Old stock is used up first, so what's left is (bought + old stock - used this week).
    const leftover = p.packQty ? Math.max(0, Math.round(((r.packs || 0) * p.packQty + (r.pantryQty || 0) + (r.fridgeQty || 0) - r.q) * 10) / 10) : null;
    next[r.n] = { at: today, qty: leftover, u: r.u };
  });
  return next;
}

// A list rewrite that only changes letter case (fresh parsley → Fresh parsley) is the same list.
export const listsMatch = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

// What the shopping assistant's email contains. The JSON is the list to follow; the lines above it
// are the same facts, one item per line, so a bot doesn't have to recover pack counts from prose.
// The share brief stays separate (buildShareText). The app does not book or pay. The email may ask
// the assistant to reserve one pickup slot, and only after a yes; it must not pay or place the order.
export function buildAssistantMail({ json, now = new Date() }) {
  const pickup = json?.pickup;
  const fmtDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  let pickupLine = "No pickup window was calculated. Ask before reserving anything, and if you are unsure, do not reserve a slot.";
  let mailed = json;
  if (pickup?.status === "book") {
    const advice = now ? pickupAdvice(pickup, now) : { advice: "ok" };
    const when = fmtDate(pickup.date);
    if (advice.advice === "past" || advice.advice === "started") {
      pickupLine = `The suggested window on ${when} has already passed. Ask lum1nou5, then reserve the earliest slot that still fits that day, never before 12:00. If none is left, say so and do not reserve one.`;
      mailed = { ...json, pickup: { date: pickup.date, status: "book", reason: "suggested window has passed; earliest remaining slot, never before 12:00, only after a yes" } };
    } else {
      const busy = pickup.busy?.length ? ` Avoid these busy times: ${pickup.busy.join(", ")}.` : "";
      pickupLine = `Reserve a slot on ${when} between ${pickup.from} and ${pickup.to}, never before 12:00. Ask lum1nou5 first and wait for a yes.${busy}`;
    }
  } else if (pickup?.reason) {
    pickupLine = `Do not reserve a slot this time (${pickup.reason}). A Saturday night duty or being away means the household chooses the slot.`;
  }
  const line = (it) => {
    const bits = [];
    if (it.search) bits.push(`search "${it.search}"`);
    if (it.product) bits.push(`usually "${it.product}"`);
    if (it.packs && it.packLabel) bits.push(`buy ${it.packs} × ${it.packLabel}`);
    if (it.need) bits.push(`need ${fmtQty(it.need.qty)} ${it.need.unit}`);
    if (it.targetKg) bits.push(`loose, about ${it.targetKg} kg`);
    else if (it.loose && it.minKg) bits.push(`loose, min ${it.minKg} kg`);
    if (it.preferred?.length) bits.push(`one of: ${it.preferred.map((p) => p.name).join(" / ")}`);
    if (it.favourites?.length) bits.push(`favourites: ${it.favourites.map((f) => (f.qty > 1 ? `${f.name} ×${f.qty}` : f.name)).join(" / ")}`);
    if (it.variety) bits.push(`${it.variety} different flavours, not plain`);
    if (it.note) bits.push(it.note);
    return `• ${it.name}${bits.length ? ` — ${bits.join("; ")}` : ""}`;
  };
  return [
    "Fill the Rimi e-veikals cart for Rimi Drive from the list below. The account is already on the right store.",
    "Search each item at https://www.rimi.lv/e-veikals/lv/meklesana?query= plus its search term, and add it with the site's add-to-cart control.",
    "You may reserve one Rimi Drive pickup slot, and only after lum1nou5 replies yes. Ask first, name the slot, and wait. Do not pay. Do not place the order. Never press Apmaksāt, Pasūtīt, or Maksāt. Turpināt reserves the slot — press it only after that yes.",
    "Slot rules: 14:00–18:00 is preferred, never before 12:00. After a Saturday night duty, or when away, do not reserve a slot. Rimi holds a reserved slot for about 45 minutes, so ask when the cart is full.",
    "No fish or seafood of any kind, including anchovies and fish sauce.",
    "Apples: Royal Gala only. Eggs: free-range only (brīvās turēšanas), never cage or barn.",
    "Buy the usual product when it is in stock. Otherwise use the search term. Buy the pack count given, or enough to cover the need, rounded up. For loose produce, buy the weight given.",
    "If a line says one of, buy one of those and nothing else. If it lists favourites, buy each of them. If it asks for different flavours, buy that many different ones.",
    "Do not add anything listed under skipped.",
    pickupLine,
    "",
    "Items:",
    ...(json?.items || []).map(line),
    "",
    "JSON (follow this if a line and the JSON disagree):",
    JSON.stringify(mailed),
    "",
  ].join("\n");
}

export const planDaysLabel = (days) => (days.length > 1 ? `${days[0]} – ${days[days.length - 1]}` : days[0]);
export const sortDays = (days) => [...days].sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b));

// A plain-text shopping brief to hand to another shopping assistant (Share button in the Rimi list).
// Separate from rimi-list.txt, whose format must not change.
export function buildShareText({ rows, weekOf, pickup, pickupDate = null, range = null, today = null, now = null }) {
  const buy = groupRows(toBuy(rows));
  const fmtDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const what = range ? `for ${fmtDate(range.from)} – ${fmtDate(range.to)}` : `week of ${fmtDate(weekOf)}`;
  const lines = [`Rimi e-veikals shopping list — ${what} (Rimi Drive, Rimi Spice, Lielirbes iela 29, Rīga)`];
  // Only the pickup worked out for this order (the Sunday before its week, or its own pickup day).
  const day = pickupDate || addDays(weekOf, -1);
  if (pickup?.status === "book" && pickup.date === day) {
    const advice = now ? pickupAdvice(pickup, now) : { ...pickup, advice: "ok" };
    if (advice.advice === "past" || advice.advice === "started") {
      lines.push(`Preferred pickup: ${fmtDate(pickup.date)} — the suggested time has passed, so pick the earliest slot that still fits.`);
    } else {
      const urgent = today && day === today ? " — TODAY, so please fill the cart right away and pick the earliest slot that fits" : "";
      lines.push(`Preferred pickup: ${fmtDate(pickup.date)}, ${pickup.from}–${pickup.to}, never before 12:00${urgent}.`);
    }
  }
  lines.push(
    "",
    "Household rules:",
    "• No fish or seafood of any kind (shellfish allergy), including hidden sources like anchovies or fish sauce.",
    "• Apples: Royal Gala only. Eggs: free-range only (brīvās turēšanas), never cage or barn.",
    "• Amounts are what we need; round up to the nearest pack. Loose produce: buy by the weight given.",
    ""
  );
  CAT_ORDER.filter((c) => buy[c]).forEach((c) => {
    lines.push(c.toUpperCase());
    buy[c].forEach((r) => {
      const p = r.product || {};
      const bits = [];
      if (p.lv) bits.push(`search "${p.lv}"`);
      if (r.targetKg) bits.push(`loose, about ${r.targetKg} kg`);
      // favourites: a basket of specific products (e.g. the snack yoghurts), all of them, with counts.
      if (p.favourites?.length) bits.push(`our favourites: ${p.favourites.map((f) => (f.qty > 1 ? `${f.name} ×${f.qty}` : f.name)).join(" / ")}`);
      else if (p.preferred?.length) bits.push(`one of: ${p.preferred.map((x) => x.name).join(" / ")}`);
      else if (p.product) bits.push(`usually "${p.product}"`);
      if (p.variety && !p.favourites?.length) bits.push(`${fmtQty(r.buy)} different flavours, not plain`);
      if (p.note && (p.favourites?.length || !p.variety)) bits.push(p.note);
      const qty = r.u === "g" || r.u === "ml" ? Math.ceil(r.buy) : fmtQty(r.buy);
      lines.push(`• ${r.n} — ${qty} ${r.u}${bits.length ? ` (${bits.join("; ")})` : ""}`);
    });
    lines.push("");
  });
  return lines.join("\n").trim() + "\n";
}
