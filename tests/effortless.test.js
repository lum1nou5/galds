import { test } from "node:test";
import assert from "node:assert/strict";
import { shoppingRows, buildListText, buildShareText, canonicalName } from "../src/lib/shopping.js";
import { pickupAdvice } from "../src/lib/pickup.js";
import { consistencyErrors } from "../src/lib/validate.js";
import { DAYS } from "../src/lib/constants.js";
import { defaultState } from "../src/lib/state.js";

const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Mon" ? 2 : 0, breakfast: 0, snack: 0, note: "" }]));
const plan = { blocks: [{ days: ["Mon"], id: "a" }, { days: ["Mon"], id: "b" }], breakfasts: [], snacks: [] };

const parsley = (n, u, q) => ({ n, q, u, c: "Produce" });

test("shopping rows that differ only by case merge under the product's spelling", () => {
  const products = { "Fresh parsley": { lv: "pētersīļi", price: 0.99 } };
  const data = {
    products,
    dinners: [
      { id: "a", ingredients: [parsley("Fresh parsley", "stalks", 4)] },
      { id: "b", ingredients: [parsley("fresh parsley", "stalks", 2)] },
    ],
    breakfasts: [],
    snacks: [],
  };
  const rows = shoppingRows({ plan, cfg, data, state: defaultState(), today: "2026-12-13" });
  const hits = rows.filter((r) => /parsley/i.test(r.n));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].n, "Fresh parsley");
  assert.equal(hits[0].u, "stalks");
  assert.equal(hits[0].q, 6);
  assert.equal(canonicalName("fresh parsley", products), "Fresh parsley");
});

test("the same ingredient in two units stays two rows, both in the product's spelling", () => {
  const data = {
    products: { "Fresh parsley": { price: 0.99 } },
    dinners: [
      { id: "a", ingredients: [parsley("Fresh parsley", "stalks", 4)] },
      { id: "b", ingredients: [parsley("fresh parsley", "bunch", 0.5)] },
    ],
    breakfasts: [],
    snacks: [],
  };
  const rows = shoppingRows({ plan, cfg, data, state: defaultState(), today: "2026-12-13" });
  const hits = rows.filter((r) => /parsley/i.test(r.n)).sort((a, b) => a.u.localeCompare(b.u));
  assert.deepEqual(hits.map((r) => [r.n, r.u]), [["Fresh parsley", "bunch"], ["Fresh parsley", "stalks"]]);
});

test("a tick stored under the other casing still keeps the row off the list", () => {
  const data = {
    products: { "Fresh parsley": {} },
    dinners: [{ id: "a", ingredients: [parsley("Fresh parsley", "stalks", 4)] }, { id: "b", ingredients: [] }],
    breakfasts: [],
    snacks: [],
  };
  const state = { ...defaultState(), have: { "fresh parsley__stalks": true } };
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-12-13" });
  const row = rows.find((r) => r.n === "Fresh parsley");
  assert.equal(row.have, true);
  assert.equal(row.buy, 0);
  const text = buildListText({ plan, cfg, rows });
  assert.ok(!/parsley/i.test(text));
});

test("a pickup suggestion that is already over is not shown", () => {
  const pickup = { date: "2026-12-13", label: "Sun 13 Dec", status: "book", from: "14:00", to: "18:00" };
  // 23:18 in Riga (UTC+2 in December).
  const late = new Date("2026-12-13T21:18:00Z");
  assert.equal(pickupAdvice(pickup, late).advice, "past");
  // 15:00 in Riga: the window is open, but 14:00 has passed.
  const mid = new Date("2026-12-13T13:00:00Z");
  assert.equal(pickupAdvice(pickup, mid).advice, "started");
  // 10:00 in Riga: 14:00 is still ahead.
  const morning = new Date("2026-12-13T08:00:00Z");
  assert.equal(pickupAdvice(pickup, morning).advice, "ok");
  assert.equal(pickupAdvice({ ...pickup, date: "2026-12-20" }, late).advice, "ok");
  assert.equal(pickupAdvice({ ...pickup, date: "2026-12-06" }, late).advice, "past");
  const text = buildShareText({
    rows: [], weekOf: "2026-12-14", pickup, today: "2026-12-13", now: late,
  });
  assert.match(text, /suggested time has passed/);
  assert.doesNotMatch(text, /14:00/);
  const future = buildShareText({ rows: [], weekOf: "2026-12-21", pickup: { ...pickup, date: "2026-12-20" }, now: late });
  assert.match(future, /14:00–18:00/);
});

test("check-data flags ingredient names that differ only by case", () => {
  const libs = [[{ id: "soup", ingredients: [parsley("fresh parsley", "stalks", 1)] }, { id: "stew", ingredients: [parsley("Fresh parsley", "stalks", 1)] }]];
  assert.match(consistencyErrors(libs).join("\n"), /differ only by case/);
  const units = [[{ id: "soup", ingredients: [parsley("Fresh parsley", "bunch", 1)] }, { id: "stew", ingredients: [parsley("Fresh parsley", "stalks", 1)] }]];
  assert.match(consistencyErrors(units).join("\n"), /bunch/);
  assert.equal(consistencyErrors([[{ id: "soup", ingredients: [parsley("Fresh parsley", "stalks", 1)] }]]).length, 0);
});
