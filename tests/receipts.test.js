import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReceipt, matchIngredient, mergeReceipts, priceUpdates, usualBuys, usualAmount, shortName, typicalSpend, purchaseSummary } from "../src/lib/receipts.js";
import { shoppingRows, buildListText } from "../src/lib/shopping.js";
import { sanitizeAdds, sanitizeState } from "../src/lib/state.js";
import { planDinners, fillsOpenPacks, openPackSpare } from "../src/lib/planner.js";
import { DEFAULT_DIET } from "../src/lib/diet.js";
import { DAYS } from "../src/lib/constants.js";

// A made-up receipt in the Rimi invoice layout (no real names or addresses).
const receipt = (date, lines, total = "12,34") => `Rēķins nr.: 3000000001 Datums: ${date}
Pasūtījuma nr.: 11100${date.replace(/\./g, "")}
Rimi Latvia SIA
Test Person
1/2
Nosaukums
10 Gāz.dzēr. Coca Cola Zero ar saldinātāju 2 GAB 0,00 € 0,57 € 21 % 0,69 € 1,38 €
11 Depozīta maksa 2 GAB 0,00 € 0,10 € - 0,10 € 0,20 €
${lines.join("\n")}
900000 Komplektēšanas maksa 1 GAB 0,00 € 1,64 € 21 % 1,99 € 1,99 €
Rēķins nr.: 3000000001 Datums: ${date}
2/2
${total} €
Rēķina kopsumma:
10,00 €
Summa bez PVN:`;

const products = {
  "Chicken breast": { lv: "vistas fileja", product: "Cāļu krūtiņas filejas Rimi 500g", packQty: 500, price: 3.5, preferred: [{ name: "Cāļu krūtiņas filejas Rimi 500g" }, { name: "Cāļu mazās filejas RIMI 400g" }] },
  Lime: { lv: "laims", product: "Laims C/48-54, 1. šķira, kg", loose: true, pieceKg: 0.07, price: 2.5 },
  Avocado: { lv: "avokado", product: "Avokado Rimi, 750g", packQty: 4, price: 3.2 },
  "Coconut milk": { lv: "kokosriekstu piens", product: "Kokosr. piens Santa Maria krēmveida 250ml", packQty: 250, price: 2.5 },
};

test("parses a Rimi receipt: wrapped names, no deposits or fees, total not mixed with the page number", () => {
  const r = parseReceipt(
    receipt("17.08.2026", [
      "40 Laims C/48-54, 1. šķira, kg 0,342 KG 0,00 € 2,31 € 21 % 2,81 € 0,96 €",
      "90 Kokosr. piens Santa Maria krēmveida",
      "250m 2 GAB 0,05 € 2,35 € 21 % 2,84 € 5,68 €",
      "210 Cāļu krūtiņas filejas Rimi 500g 1 GAB 0,00 € 3,29 € 12 % 3,69 € 3,69 €",
    ])
  );
  assert.equal(r.date, "2026-08-17");
  assert.equal(r.total, 12.34);
  assert.equal(r.fee, 1.99);
  assert.deepEqual(r.lines.map((l) => l.name), ["Gāz.dzēr. Coca Cola Zero ar saldinātāju", "Laims C/48-54, 1. šķira, kg", "Kokosr. piens Santa Maria krēmveida 250m", "Cāļu krūtiņas filejas Rimi 500g"]);
  assert.deepEqual(r.lines[1], { name: "Laims C/48-54, 1. šķira, kg", qty: 0.342, unit: "kg", price: 2.81, total: 0.96 });
  assert.equal(r.lines[2].qty, 2);
  assert.equal(parseReceipt("not a receipt"), null);
  // Not personal: nothing but products, prices and totals.
  assert.ok(!JSON.stringify(r).includes("Test Person"));
});

test("matches receipt names to library ingredients, including cut-off names and alternatives", () => {
  assert.deepEqual(matchIngredient("Kokosr. piens Santa Maria krēmveida 250m", products), { n: "Coconut milk", how: "product" });
  assert.deepEqual(matchIngredient("Cāļu mazās filejas RIMI 400g", products), { n: "Chicken breast", how: "preferred" });
  assert.equal(matchIngredient("Gāz.dzēr. Coca Cola Zero ar saldinātāju", products), null);
  assert.equal(matchIngredient("Laims", products), null, "too short to match on a prefix");
});

test("prices follow the latest receipt, only for the usual product and matching units", () => {
  const a = parseReceipt(receipt("01.08.2026", ["210 Cāļu krūtiņas filejas Rimi 500g 1 GAB 0,00 € 3,29 € 12 % 3,59 € 3,59 €"]));
  const b = parseReceipt(receipt("15.08.2026", ["210 Cāļu krūtiņas filejas Rimi 500g 1 GAB 0,00 € 3,29 € 12 % 3,69 € 3,69 €", "50 Laims C/48-54, 1. šķira, kg 1 GAB 0,00 € 0,30 € 21 % 0,35 € 0,35 €", "60 Cāļu mazās filejas RIMI 400g 1 GAB 0,00 € 2,70 € 12 % 2,99 € 2,99 €"]));
  const { receipts, added } = mergeReceipts([a], [b, a]);
  assert.equal(added, 1, "re-importing a receipt replaces it");
  assert.equal(receipts.length, 2);
  // Lime bought per piece doesn't overwrite its per-kg price; the mini fillets (an alternative) don't touch the price.
  assert.deepEqual(priceUpdates(receipts, products), [{ n: "Chicken breast", from: 3.5, to: 3.69, date: "2026-08-15" }]);
});

test("usual buys: bought in enough recent orders, amounts in the way it's usually bought", () => {
  const weeks = ["05.01.2026", "12.01.2026", "19.01.2026", "26.01.2026"];
  const rs = weeks.map((d, i) =>
    parseReceipt(
      receipt(d, [
        `70 Avokado Rimi, 750g 1 GAB 0,00 € 2,82 € 21 % 3,41 € 3,41 €`,
        i < 3 ? "40 Laims C/48-54, 1. šķira, kg 0,3 KG 0,00 € 2,31 € 21 % 2,81 € 0,84 €" : "40 Laims C/48-54, 1. šķira, kg 1 GAB 0,00 € 0,30 € 21 % 0,35 € 0,35 €",
        i === 0 ? "80 Kefīrs Straupe 2,5% 1kg 1 GAB 0,00 € 1,40 € 21 % 1,66 € 1,66 €" : "",
      ].filter(Boolean))
    )
  );
  const usual = usualBuys(rs, products, { window: 12, minShare: 0.25, minTimes: 3 });
  const by = Object.fromEntries(usual.map((u) => [u.n || u.name, u]));
  assert.ok(!by["Kefīrs Straupe 2,5% 1kg"], "once isn't usual");
  assert.equal(by.Avocado.times, 4);
  assert.equal(by.Lime.unit, "kg");
  assert.equal(by.Lime.per, 0.3);
  assert.equal(by["Gāz.dzēr. Coca Cola Zero ar saldinātāju"].per, 2);
  // In recipe units: 0.3 kg of limes ≈ 4 pieces; one avocado pack = 4 pcs; Coca-Cola keeps its receipt name and price.
  assert.deepEqual(usualAmount(by.Lime, { u: "pcs", c: "Produce" }, products), { n: "Lime", q: 4, u: "pcs", c: "Produce" });
  assert.deepEqual(usualAmount(by.Avocado, { u: "pcs", c: "Produce" }, products), { n: "Avocado", q: 4, u: "pcs", c: "Produce" });
  assert.deepEqual(usualAmount(by["Gāz.dzēr. Coca Cola Zero ar saldinātāju"], null, products), { n: "Coca Cola Zero ar saldinātāju", q: 2, u: "pcs", c: "Pantry", p: "Gāz.dzēr. Coca Cola Zero ar saldinātāju", price: 0.69 });
  assert.equal(shortName("Grieķu jogurts Baltais ar auzām, zemen."), "Grieķu jogurts Baltais ar auzām");
  const sum = purchaseSummary(rs, products, "2026-02-01");
  assert.equal(sum.orders.length, 4);
  assert.equal(typicalSpend([{ total: 40 }, { total: 230 }, { total: 55 }, { total: 60 }]).median, 57.5, "a party order doesn't skew it");
});

const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 0, breakfast: 0, snack: 0, note: "" }]));
const ing = (n, q, u, c) => ({ n, q, u, c });
const recipe = (id, ingredients) => ({ id, name: id, time: 20, veg: false, batch: false, tags: [], protein: "~30 g", ingredients, steps: ["Cook."] });

test("one-off additions join the list for their week only; recipe amounts and unknown items both work", () => {
  const data = { dinners: [recipe("tacos", [ing("Avocado", 1, "pcs", "Produce")])], breakfasts: [], snacks: [], products };
  const plan = { blocks: [{ days: ["Mon"], id: "tacos" }], breakfasts: [], snacks: [] };
  const c = { ...cfg, Mon: { ...cfg.Mon, dinner: 2 } };
  const adds = {
    "2026-12-07": [{ n: "Avocado", q: 4, u: "pcs", c: "Produce" }, { n: "Coca Cola Zero ar saldinātāju", q: 2, u: "pcs", c: "Pantry", p: "Gāz.dzēr. Coca Cola Zero ar saldinātāju", price: 0.69 }],
    "2026-11-30": [{ n: "Lime", q: 3, u: "pcs", c: "Produce" }],
  };
  const state = { weekOf: "2026-12-07", settings: { staples: [], diet: DEFAULT_DIET }, have: {}, pantry: {}, adds };
  const rows = shoppingRows({ plan, cfg: c, data, state, today: "2026-12-05" });
  const avo = rows.find((r) => r.n === "Avocado");
  assert.equal(avo.buy, 5);
  assert.equal(avo.addedQ, 4);
  assert.equal(avo.packs, 2);
  const cola = rows.find((r) => r.n.startsWith("Coca"));
  assert.equal(cola.added, true);
  assert.equal(cola.cost, 1.38);
  assert.equal(cola.product.product, "Gāz.dzēr. Coca Cola Zero ar saldinātāju");
  assert.ok(!rows.some((r) => r.n === "Lime"), "another week's additions stay there");
  // The rimi-list.txt line template is unchanged; additions are just more lines.
  assert.match(buildListText({ plan, cfg: c, rows }), /^• Coca Cola Zero ar saldinātāju — 2 pcs$/m);
});

test("additions are kept only for open weeks and only when valid", () => {
  const out = sanitizeAdds({ "2026-12-07": [{ n: "Lime", q: 3, u: "pcs", c: "Produce" }, { n: "", q: 1, u: "pcs", c: "Produce" }, { n: "X", q: 1, u: "pcs", c: "Toys" }], "2026-10-05": [{ n: "Lime", q: 3, u: "pcs", c: "Produce" }], nope: [] }, "2026-12-05");
  assert.deepEqual(out, { "2026-12-07": [{ n: "Lime", q: 3, u: "pcs", c: "Produce" }] });
  const s = sanitizeState({ settings: { usualHidden: ["name:brokoļi rimi 350 g", 3] }, purchases: { orders: [{ date: "2026-08-17", total: 59.68, items: 29 }], usual: [{ key: "ing:Lime", name: "Laims", times: 8, of: 12 }] } });
  assert.deepEqual(s.settings.usualHidden, ["name:brokoļi rimi 350 g"]);
  assert.equal(s.purchases.orders.length, 1);
});

test("less waste by pack: a dinner that fits in an already-open pack comes up more often", () => {
  const dinners = [
    recipe("a", [ing("Chicken breast", 250, "g", "Meat & poultry")]),
    recipe("b", [ing("Chicken breast", 250, "g", "Meat & poultry")]),
    recipe("c", [ing("Mushrooms", 250, "g", "Produce")]),
  ];
  const c = { ...cfg, Mon: { ...cfg.Mon, dinner: 2 }, Tue: { ...cfg.Tue, dinner: 2 } };
  const filters = { lessWaste: true, mealPrep: false, prepSize: 2 };
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const share = (prods) => {
    let b = 0;
    for (let i = 0; i < 3000; i++) if (planDinners({ cfg: c, filters, data: { dinners, products: prods }, locks: { Mon: "a" }, diet: DEFAULT_DIET, rng })[1].id === "b") b++;
    return b / 3000;
  };
  const withPacks = share(products);
  const without = share({});
  // Shared perishable alone: 1.35 : 1 (≈ 57%); fitting the other half of the 500 g pack: 2.16 : 1 (≈ 68%).
  assert.ok(without > 0.52 && without < 0.62, `without packs ${without}`);
  assert.ok(withPacks > 0.63 && withPacks < 0.73, `with packs ${withPacks}`);
  const ctx = { products, amounts: new Map([["Chicken breast|g", 250]]) };
  assert.equal(openPackSpare(ctx, "Chicken breast", "g"), 250);
  assert.deepEqual(fillsOpenPacks(dinners[1], ctx), ["Chicken breast"]);
  assert.deepEqual(fillsOpenPacks(dinners[1], ctx, 2), [], "500 g for four servings needs a new pack");
});
