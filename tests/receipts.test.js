import { test } from "node:test";
import assert from "node:assert/strict";
import { planDinners, fillsOpenPacks, openPackSpare } from "../src/lib/planner.js";
import { DEFAULT_DIET } from "../src/lib/diet.js";
import { DAYS } from "../src/lib/constants.js";

const products = {
  "Chicken breast": { lv: "vistas fileja", product: "Cāļu krūtiņas filejas Rimi 500g", packQty: 500, price: 3.5, preferred: [{ name: "Cāļu krūtiņas filejas Rimi 500g" }, { name: "Cāļu mazās filejas RIMI 400g" }] },
  Lime: { lv: "laims", product: "Laims C/48-54, 1. šķira, kg", loose: true, pieceKg: 0.07, price: 2.5 },
  Avocado: { lv: "avokado", product: "Avokado Rimi, 750g", packQty: 4, price: 3.2 },
  "Coconut milk": { lv: "kokosriekstu piens", product: "Kokosr. piens Santa Maria krēmveida 250ml", packQty: 250, price: 2.5 },
};

const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 0, breakfast: 0, snack: 0, note: "" }]));
const ing = (n, q, u, c) => ({ n, q, u, c });
const recipe = (id, ingredients) => ({ id, name: id, time: 20, veg: false, batch: false, tags: [], protein: "~30 g", ingredients, steps: ["Cook."] });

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
