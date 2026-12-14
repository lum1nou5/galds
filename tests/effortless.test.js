import { test } from "node:test";
import assert from "node:assert/strict";
import { shoppingRows, buildListText, buildShareText, buildAssistantMail, canonicalName, listExceptions, listsMatch } from "../src/lib/shopping.js";
import { pickupAdvice } from "../src/lib/pickup.js";
import { homeMode, screenMode, cookingLead } from "../src/lib/home.js";
import { displayName, orderFailureCopy, buildSlotAnswerMail } from "../src/lib/orderCopy.js";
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

test("home mode follows the order and whether today is in that week", () => {
  const week = { weekOf: "2026-12-14", order: { status: "none", weekOf: "2026-12-14" } };
  assert.equal(homeMode(week, "2026-12-13"), "planning");
  assert.equal(homeMode({ ...week, order: { status: "sent", weekOf: "2026-12-14" } }, "2026-12-13"), "sent");
  assert.equal(homeMode({ ...week, order: { status: "sending", weekOf: "2026-12-14" } }, "2026-12-13"), "sent");
  assert.equal(homeMode({ ...week, order: { status: "placed", weekOf: "2026-12-14" } }, "2026-12-16"), "cooking");
  assert.equal(homeMode({ ...week, order: { status: "error", weekOf: "2026-12-14" } }, "2026-12-13"), "planning");
  assert.equal(homeMode({ ...week, bridge: { id: "b" } }, "2026-12-13"), "bridge");
  assert.equal(screenMode({ ...week, bridge: { id: "b" }, order: { status: "sent", weekOf: "2026-12-14" } }, "2026-12-13", "next"), "sent");
  assert.equal(screenMode(week, "2026-12-16", "this"), "cooking");
});

test("list exceptions are the unpriced rows, partial leftovers and two-unit names", () => {
  const rows = [
    { n: "Apple", u: "pcs", buy: 1, have: false, staple: false, product: { price: 1 } },
    { n: "Fresh parsley", u: "bunch", buy: 1, have: false, staple: false, product: { price: 1 }, fridgeQty: 0 },
    { n: "Fresh parsley", u: "stalks", buy: 1, have: false, staple: false, product: { price: 1 } },
    { n: "Mystery", u: "pcs", buy: 1, have: false, staple: false, product: {} },
    { n: "Lime", u: "pcs", buy: 1, have: false, staple: false, product: { price: 1 }, fridgeQty: 1 },
  ];
  const { rows: flagged } = listExceptions(rows);
  assert.deepEqual(flagged.map((r) => `${r.n} ${r.u}`), ["Fresh parsley bunch", "Fresh parsley stalks", "Mystery pcs", "Lime pcs"]);
});

test("check-data flags ingredient names that differ only by case", () => {
  const libs = [[{ id: "soup", ingredients: [parsley("fresh parsley", "stalks", 1)] }, { id: "stew", ingredients: [parsley("Fresh parsley", "stalks", 1)] }]];
  assert.match(consistencyErrors(libs).join("\n"), /differ only by case/);
  const units = [[{ id: "soup", ingredients: [parsley("Fresh parsley", "bunch", 1)] }, { id: "stew", ingredients: [parsley("Fresh parsley", "stalks", 1)] }]];
  assert.match(consistencyErrors(units).join("\n"), /bunch/);
  assert.equal(consistencyErrors([[{ id: "soup", ingredients: [parsley("Fresh parsley", "stalks", 1)] }]]).length, 0);
});

test("a list that only changed case is the same list", () => {
  assert.equal(listsMatch("• fresh parsley — 1 bunch\n", "• Fresh parsley — 1 bunch\n"), true);
  assert.equal(listsMatch("• Fresh parsley — 1 bunch\n", "• Fresh parsley — 2 bunch\n"), false);
});

test("the assistant email names packs, forbids paying, and asks before reserving a slot", () => {
  const json = {
    pickup: { date: "2026-12-13", status: "book", from: "14:00", to: "18:00" },
    items: [{ name: "Chicken breast", search: "vistas fileja", product: "Rimi mini fillets 400g", packs: 1, packLabel: "400 g", need: { qty: 200, unit: "g" } }],
    skipped: { staples: ["Salt"], haveAtHome: [] },
  };
  const late = new Date("2026-12-13T21:18:00Z");
  const text = buildAssistantMail({ json, now: late });
  assert.match(text, /Do not pay/);
  assert.match(text, /Do not place the order/);
  assert.match(text, /meklesana\?query=/);
  assert.match(text, /Never press Apmaksāt/);
  assert.match(text, /only after lum1nou5 replies yes/);
  assert.match(text, /14:00–18:00 is preferred/);
  assert.match(text, /never before 12:00/);
  assert.match(text, /Saturday night duty/);
  assert.match(text, /search "vistas fileja"/);
  assert.match(text, /buy 1 × 400 g/);
  assert.match(text, /already passed/);
  assert.doesNotMatch(text, /between 14:00/);
  assert.doesNotMatch(text, /"from":"14:00"/);
  assert.doesNotMatch(text, /Do not reserve a pickup slot/);
  assert.match(text, /"name":"Chicken breast"/);
  const future = buildAssistantMail({ json: { ...json, pickup: { ...json.pickup, date: "2026-12-20" } }, now: late });
  assert.match(future, /14:00 and 18:00/);
  assert.match(future, /Ask lum1nou5 first/);
  assert.doesNotMatch(future, /Do not reserve it/);
  const away = buildAssistantMail({ json: { ...json, pickup: { date: "2026-12-20", status: "manual", reason: "away on Sunday" } }, now: late });
  assert.match(away, /Do not reserve a slot this time/);
});

test("a lowercase list name is capitalised on screen only", () => {
  assert.equal(displayName("canned peas"), "Canned peas");
  assert.equal(displayName("Fresh parsley"), "Fresh parsley");
  assert.equal(displayName(""), "");
});

test("an email that never left is not titled as a failed cart", () => {
  assert.equal(orderFailureCopy("Couldn't email your shopping assistant: down").title, "The list didn't send");
  assert.equal(orderFailureCopy("Rimi cart timed out").title, "Cart not filled");
  assert.equal(orderFailureCopy("gmail rejected it").bar, "Tap to send again");
});

test("cooking leads with today, and the next-week tab stays the list", () => {
  assert.equal(cookingLead("cooking", { tabs: false, currentKey: "main" }), true);
  assert.equal(cookingLead("cooking", { tabs: true, shownTab: "this", currentKey: "cooking" }), true);
  assert.equal(cookingLead("cooking", { tabs: true, shownTab: "next", currentKey: "cooking" }), false);
  assert.equal(cookingLead("planning", { tabs: false }), false);
  assert.equal(cookingLead("sent", { tabs: false }), false);
});

test("a yes mail may reserve one slot, and a no mail forbids it", () => {
  const now = new Date("2026-12-13T10:00:00+02:00");
  const pickup = { date: "2026-12-20", status: "book", from: "14:00", to: "18:00", label: "Sun 20 Dec" };
  const yes = buildSlotAnswerMail({ yes: true, pickup, now });
  assert.match(yes, /said yes/);
  assert.match(yes, /between 14:00 and 18:00/);
  assert.match(yes, /Do not pay/);
  assert.doesNotMatch(yes, /Items:/);
  const no = buildSlotAnswerMail({ yes: false, pickup, now });
  assert.match(no, /Do not reserve a pickup slot/);
  assert.match(no, /Do not pay/);
  assert.doesNotMatch(no, /between 14:00/);
  const past = buildSlotAnswerMail({ yes: true, pickup: { ...pickup, date: "2026-12-13" }, now: new Date("2026-12-14T10:00:00+02:00") });
  assert.match(past, /earliest remaining/);
  assert.doesNotMatch(past, /between 14:00/);
  const manual = buildSlotAnswerMail({ yes: true, pickup: { date: "2026-12-20", status: "manual", reason: "night duty on Saturday" }, now });
  assert.match(manual, /Do not reserve a pickup slot/);
  assert.match(manual, /night duty/);
});

test("a slot answer does not book, and marking the cart ready does not open Rimi", async () => {
  const { answerSlot, noteSlotEmail, markCartReady } = await import("../server/core.js");
  const base = { ...defaultState(), weekOf: "2026-12-14", order: { status: "sent", weekOf: "2026-12-14" }, booked: null };
  const answered = answerSlot(base, true, "2026-12-14T10:00:00.000Z");
  assert.equal(answered.order.status, "sent");
  assert.equal(answered.order.slotAnswer.yes, true);
  assert.equal(answered.booked, null);
  const noted = noteSlotEmail(answered, "main", { at: answered.order.slotAnswer.at, emailed: true });
  assert.equal(typeof noted.order.slotAnswer.emailed, "string");
  const newer = answerSlot(noted, false, "2026-12-14T10:00:01.000Z");
  const stale = noteSlotEmail(newer, "main", { at: answered.order.slotAnswer.at, error: "down" });
  assert.equal(stale.order.slotAnswer.yes, false);
  assert.equal(stale.order.slotAnswer.error, null);
  assert.equal(stale.order.status, "sent");
  const failed = noteSlotEmail(answered, "main", { at: answered.order.slotAnswer.at, error: "down" });
  assert.equal(failed.order.status, "sent");
  assert.match(failed.order.slotAnswer.error, /down/);
  const ready = markCartReady(base);
  assert.equal(ready.order.status, "filled");
  assert.equal(ready.order.readySource, "app");
  assert.equal(ready.order.result, null);
  assert.equal(ready.booked, null);
  assert.throws(() => markCartReady(ready));
  assert.throws(() => answerSlot({ ...base, order: { status: "none", weekOf: "2026-12-14" } }, true));
});

test("a finished email doesn't overwrite a cancel or a newer send", async () => {
  const { markSending, finishEmail } = await import("../server/core.js");
  const order = { status: "approved", weekOf: "2026-12-14", approvedAt: "2026-12-13T12:00:00.000Z" };
  const state = { ...defaultState(), weekOf: "2026-12-14", order };
  const sending = markSending(state);
  assert.equal(sending.order.status, "sending");
  const sent = finishEmail(sending, "main", { approvedAt: order.approvedAt, to: "bot@example.com" });
  assert.equal(sent.order.status, "sent");
  const cancelled = { ...sending, order: { status: "none", weekOf: "2026-12-14" } };
  assert.equal(finishEmail(cancelled, "main", { approvedAt: order.approvedAt, to: "bot@example.com" }).order.status, "none");
  const failed = finishEmail(sending, "main", { approvedAt: order.approvedAt, error: "Couldn't email your shopping assistant: down" });
  assert.equal(failed.order.status, "error");
  const newer = markSending({ ...state, order: { ...order, approvedAt: "2099-01-01T00:00:00.000Z" } });
  const left = finishEmail(newer, "main", { approvedAt: order.approvedAt, to: "bot@example.com" });
  assert.equal(left.order.status, "sending");
  assert.equal(left.order.approvedAt, newer.order.approvedAt);
});
