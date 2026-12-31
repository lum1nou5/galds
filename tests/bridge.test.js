import { test } from "node:test";
import assert from "node:assert/strict";
import { loadData } from "../server/data.js";
import { earliestPickup, tonightFits, startBridge, coversToday, atHomeDinners, emergencyExtras } from "../src/lib/bridge.js";
import { slotView, slotMerge, withSlot, focusSlot } from "../src/lib/slots.js";
import { approveSlot, cancelSlot, startBridgeIn, markManual, tickItem } from "../server/core.js";
import { shoppingRows } from "../src/lib/shopping.js";
import { carryStock, sanitizeCarry } from "../src/lib/fridge.js";
import { seafoodHit } from "../src/lib/validate.js";
import { rosterMismatches } from "../src/lib/roster.js";
import { parseIcs } from "../server/ics.js";
import { nudgeFor } from "../server/nudge.js";
import { defaultState, sanitizeState, sanitizeBridge } from "../src/lib/state.js";
import { DAYS } from "../src/lib/constants.js";

const data = loadData();
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
// Riga is UTC+2 in December.
const riga = (date, hhmm) => new Date(`${date}T${hhmm}:00+02:00`);
const THU = "2026-12-03";
const base = () => sanitizeState({ ...defaultState(), weekOf: "2026-12-07" }, data);

test("earliest pickup: now + lead on the half hour, tomorrow when it's too late", () => {
  assert.deepEqual(earliestPickup(riga(THU, "13:10"), { fillLeadMin: 120 }), { date: THU, from: 15 * 60 + 30 });
  assert.deepEqual(earliestPickup(riga(THU, "08:00"), { fillLeadMin: 120 }), { date: THU, from: 12 * 60 }); // never before 12:00
  assert.equal(earliestPickup(riga(THU, "20:00"), { fillLeadMin: 120 }).date, "2026-12-04");
});

test("tonight's dinner only when pickup + travel + a quick dinner fits", () => {
  assert.equal(tonightFits(riga(THU, "13:00"), { latestDinner: "20:30" }).fits, true);
  const late = tonightFits(riga(THU, "18:00"), { latestDinner: "20:30" });
  assert.equal(late.possible, true);
  assert.equal(late.fits, false);
  assert.equal(tonightFits(riga(THU, "20:00"), {}).possible, false);
});

test("startBridge covers today to Sunday, skips past days, quick dinner tonight", () => {
  const b = startBridge(base(), data, { now: riga(THU, "13:00"), rng: seeded(3) });
  assert.equal(b.weekOf, "2026-11-30");
  assert.deepEqual(b.range, { from: THU, to: "2026-12-06" });
  assert.equal(b.pickupDate, THU);
  ["Mon", "Tue", "Wed"].forEach((d) => assert.deepEqual([b.cfg[d].dinner, b.cfg[d].breakfast, b.cfg[d].snack], [0, 0, 0]));
  assert.equal(b.cfg.Thu.breakfast, 0);
  assert.ok(b.cfg.Thu.dinner > 0);
  const thu = b.plan.blocks.find((x) => x.days.includes("Thu"));
  assert.ok(thu, "a dinner tonight");
  assert.ok(data.dinners.find((r) => r.id === thu.id).time <= 30, "tonight's dinner is quick");
  ["Fri", "Sat", "Sun"].forEach((d) => assert.ok(b.plan.blocks.some((x) => x.days.includes(d)), `dinner on ${d}`));
});

test("startBridge without tonight starts the plan tomorrow", () => {
  const b = startBridge(base(), data, { now: riga(THU, "13:00"), includeTonight: false, rng: seeded(3) });
  assert.equal(b.cfg.Thu.dinner, 0);
  assert.equal(b.range.from, "2026-12-04");
  assert.ok(!b.plan.blocks.some((x) => x.days.includes("Thu")));
});

test("slot views: bridge edits land in state.bridge, the regular week is untouched", () => {
  const s = { ...base(), bridge: startBridge(base(), data, { now: riga(THU, "13:00"), rng: seeded(3) }) };
  const v = slotView(s, "bridge");
  assert.equal(v.weekOf, "2026-11-30");
  assert.ok(v.settings.diet.extras.some((e) => e.emergency), "emergency basics travel as extras");
  const next = withSlot(s, "bridge", (x) => ({ ...x, have: { "Rice__g": true } }));
  assert.deepEqual(next.bridge.have, { "Rice__g": true });
  assert.deepEqual(next.have, s.have);
  assert.equal(next.weekOf, "2026-12-07");
  assert.equal(next.settings, s.settings, "settings stay the state's own");
  assert.equal(slotMerge(s, "main", s), s);
});

test("approving the bridge carries its spare packs into the next order; cancelling drops them", () => {
  let s = { ...base(), bridge: startBridge(base(), data, { now: riga(THU, "13:00"), rng: seeded(3) }) };
  s = approveSlot(s, data, "bridge");
  assert.equal(s.bridge.order.status, "approved");
  assert.equal(s.order.status, "none");
  assert.ok(s.carry && s.carry.date === THU);
  assert.equal(focusSlot(s), "bridge");
  // The bridge's brief names its own days (and says TODAY when the pickup is today).
  assert.match(s.bridge.order.brief, /for Thu 3 Dec – Sun 6 Dec/);
  assert.equal(s.bridge.order.json.pickupDate, THU);
  assert.deepEqual(s.bridge.order.json.range, { from: THU, to: "2026-12-06" });
  // The emergency basics are on the bridge's list (pantry is empty).
  assert.ok(s.bridge.order.json.items.some((i) => i.name === "Red lentils"));
  const c = cancelSlot(s, "bridge");
  assert.equal(c.bridge.order.status, "none");
  assert.equal(c.carry, null);
});

test("carry counts against the next list and is used up by the regular order", () => {
  const carry = sanitizeCarry({ date: THU, items: [{ n: "Carrots", u: "pcs", c: "Produce", q: 3, junk: 1 }, { n: "bad" }] });
  assert.deepEqual(carry.items, [{ n: "Carrots", u: "pcs", c: "Produce", q: 3 }]);
  assert.equal(carryStock(carry, { n: "Carrots", u: "pcs" }, "2026-12-06"), 3);
  assert.equal(carryStock(carry, { n: "Carrots", u: "pcs" }, "2026-12-30"), 0, "expires");
  let s = { ...base(), carry, plan: null };
  s = { ...s, plan: { blocks: [], breakfasts: [], snacks: [] } };
  const withPlan = startBridge(base(), data, { now: riga(THU, "13:00"), rng: seeded(5) });
  s = { ...s, cfg: { ...withPlan.cfg, Mon: { dinner: 2, breakfast: 2, snack: 0, note: "" } }, plan: withPlan.plan };
  const rowsWith = shoppingRows({ plan: s.plan, cfg: s.cfg, data, state: s, today: "2026-12-06" });
  const rowsWithout = shoppingRows({ plan: s.plan, cfg: s.cfg, data, state: { ...s, carry: null }, today: "2026-12-06" });
  const carrots = (rows) => rows.find((r) => r.n === "Carrots" && r.u === "pcs");
  if (carrots(rowsWithout)) assert.ok((carrots(rowsWith).fridgeQty || 0) >= 3);
  const approved = approveSlot(s, data, "main");
  assert.equal(approved.carry, null);
  assert.deepEqual(approved.order.carryBefore, carry);
});

test("a second bridge can't replace one already sent; shop-by-hand ticks", () => {
  let s = { ...base(), bridge: startBridge(base(), data, { now: riga(THU, "13:00"), rng: seeded(3) }) };
  s = approveSlot(s, data, "bridge");
  assert.throws(() => startBridgeIn(s, data, { now: riga(THU, "14:00") }), /already on its way/);
  s = withSlot(s, "bridge", markManual);
  assert.equal(s.bridge.order.status, "manual");
  const name = s.bridge.order.json.items[0].name;
  s = withSlot(s, "bridge", (v) => tickItem(v, name, true));
  assert.deepEqual(s.bridge.order.got, { [name]: true });
});

test("coversToday: a cooking week still counts after next week is on screen", () => {
  const cooking = {
    ...base(),
    weekOf: "2026-12-07",
    order: { status: "placed", weekOf: "2026-11-30" },
    cooking: { weekOf: "2026-11-30", cfg: {}, plan: { blocks: [], breakfasts: [], snacks: [] } },
    history: [],
  };
  assert.equal(coversToday(cooking, THU), "main");
});

test("coversToday: bridge, regular order, or nothing", () => {
  const s = base();
  assert.equal(coversToday(s, THU), null);
  const b = { ...s, bridge: { ...startBridge(s, data, { now: riga(THU, "13:00"), rng: seeded(3) }), order: { status: "sent", weekOf: "2026-11-30" } } };
  assert.equal(coversToday(b, THU), "bridge");
});

test("emergency basics only when the bridge asks for them", () => {
  assert.equal(emergencyExtras({}, { emergency: false }).length, 0);
  assert.equal(emergencyExtras({ emergency: [{ n: "Rice", q: 400, u: "g", c: "Pantry", on: false }] }, { emergency: true }).length, 0);
  assert.ok(emergencyExtras({}, { emergency: true }).length >= 5);
});

test("at-home dinners respect the diet and never seafood", () => {
  const s = { ...base(), pantry: { Pasta: { qty: 500, u: "g", at: THU }, "Canned tomatoes": { qty: 800, u: "g", at: THU } } };
  for (const d of atHomeDinners(data, s, THU, 5)) {
    const r = data.dinners.find((x) => x.id === d.id);
    assert.equal(seafoodHit([r.name, ...r.ingredients.map((i) => i.n)].join(" ")), null);
  }
});

test("seafood gate catches hidden sources", () => {
  assert.ok(seafoodHit("2 tbsp fish sauce"));
  assert.ok(seafoodHit("Caesar dressing with anchovies"));
  assert.equal(seafoodHit("Chicken breast, rice, carrots"), null);
});

test("roster vs personal calendar: a duty in one but not the other", () => {
  const personal = [{ summary: "Check-in RIX 06:10", start: { dateTime: "2026-12-08T04:10:00Z" }, end: { dateTime: "2026-12-08T05:00:00Z" } }];
  const msgs = rosterMismatches({ pilot: [], personal, from: "2026-12-07", to: "2026-12-13" });
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /no duty/);
  const pilot = [{ summary: "BT301 RIX-ARN", start: { dateTime: "2026-12-08T05:10:00Z" }, end: { dateTime: "2026-12-08T07:00:00Z" } }];
  assert.equal(rosterMismatches({ pilot, personal, from: "2026-12-07", to: "2026-12-13" }).length, 0);
});

test("ICS: time zones, all-day, weekly repeats with an exception", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:a",
    "SUMMARY:BT301 RIX-ARN",
    "DTSTART;TZID=Europe/Riga:20261208T071000",
    "DTEND;TZID=Europe/Riga:20261208T090000",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:b",
    "SUMMARY:Off",
    "DTSTART;VALUE=DATE:20261209",
    "DTEND;VALUE=DATE:20261210",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:c",
    "SUMMARY:Gym",
    "DTSTART:20261130T160000Z",
    "DURATION:PT1H",
    "RRULE:FREQ=WEEKLY;BYDAY=MO,WE",
    "EXDATE:20261209T160000Z",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const ev = parseIcs(ics, { fromMs: Date.parse("2026-12-07T00:00:00Z"), toMs: Date.parse("2026-12-14T00:00:00Z") });
  const flight = ev.find((e) => e.summary.startsWith("BT301"));
  assert.equal(flight.start.dateTime, "2026-12-08T05:10:00.000Z");
  assert.deepEqual(ev.find((e) => e.summary === "Off").start, { date: "2026-12-09" });
  const gym = ev.filter((e) => e.summary === "Gym").map((e) => e.start.dateTime);
  assert.deepEqual(gym, ["2026-12-07T16:00:00.000Z"], "Wednesday's is excepted");
});

test("nudges: missed week, unplanned next week, unsent by Thursday evening, once each", () => {
  const s = { ...base(), weekOf: "2026-11-30", plan: null, order: { status: "none", weekOf: "2026-11-30" } };
  const monday = nudgeFor(s, riga("2026-11-30", "10:00"));
  assert.match(monday.key, /^bridge:2026-11-30/);
  assert.equal(nudgeFor({ ...s, nudged: { [monday.key]: "x" } }, riga("2026-11-30", "10:00")).key, "plan:2026-12-07");
  assert.equal(nudgeFor(s, riga("2026-11-30", "22:00")), null, "quiet at night");
  // Next week planned but not sent: Thursday 18:00 on.
  const planned = { ...base(), bridge: { ...startBridge(base(), data, { now: riga(THU, "13:00"), rng: seeded(3) }), order: { status: "sent", weekOf: "2026-11-30" } }, plan: { blocks: [], breakfasts: [], snacks: [] } };
  assert.equal(nudgeFor(planned, riga(THU, "12:00")), null);
  assert.equal(nudgeFor(planned, riga(THU, "18:30")).key, "send:2026-12-07");
});

test("bridge state survives sanitizing and is dropped after its Sunday", () => {
  const s = { ...base(), bridge: startBridge(base(), data, { now: riga(THU, "13:00"), rng: seeded(3) }) };
  const stored = JSON.parse(JSON.stringify(s.bridge));
  // Pinned dates, so the test doesn't depend on today's date.
  const kept = sanitizeBridge(stored, data, THU);
  assert.ok(kept?.plan);
  assert.ok(DAYS.every((d) => kept.cfg[d]));
  assert.ok(sanitizeBridge(stored, data, "2026-12-06"), "kept through its Sunday");
  assert.equal(sanitizeBridge(stored, data, "2026-12-07"), null, "dropped after it");
});

test("swap goes through every option before repeating, and a short plan needs fewer veg days", async () => {
  const { swapInPlan } = await import("../src/lib/planner.js");
  const diet = { ...base().settings.diet, minVeg: 2 };
  const filters = { vegOnly: false, quickOnly: false, mealPrep: true, prepSize: 2, lessWaste: false };
  const veg = data.dinners.find((r) => r.veg && r.batch);
  // Thu–Sun with one veg block of 2 days: 2 × 4/7 rounds to 1, so a non-veg swap is still too few...
  const short = { blocks: [{ days: ["Thu"], id: "quesadilla" }, { days: ["Fri", "Sat"], id: veg.id }, { days: ["Sun"], id: "stirfry" }], breakfasts: [], snacks: [] };
  for (let i = 0; i < 10; i++) assert.ok(data.dinners.find((r) => r.id === swapInPlan({ plan: short, group: "blocks", idx: 1, filters, data, diet, rng: seeded(i + 1) }).blocks[1].id).veg);
  // ...but with another veg dinner in the plan the minimum is met, so any batch dinner can come.
  const vegQuick = data.dinners.find((r) => r.veg && !r.batch).id;
  const ok = { ...short, blocks: [{ days: ["Thu"], id: vegQuick }, ...short.blocks.slice(1)] };
  const picks = new Set(Array.from({ length: 30 }, (_, i) => swapInPlan({ plan: ok, group: "blocks", idx: 1, filters, data, diet, rng: seeded(i + 1) }).blocks[1].id));
  assert.ok([...picks].some((id) => !data.dinners.find((r) => r.id === id).veg), "non-veg allowed");
  // Skip: no repeats until the pool is used up.
  let plan = { blocks: [{ days: ["Fri", "Sat"], id: "bolognese" }], breakfasts: [], snacks: [] };
  const seen = ["bolognese"];
  for (let i = 0; i < 8; i++) {
    plan = swapInPlan({ plan, group: "blocks", idx: 0, filters, data, diet: { ...diet, minVeg: 0 }, skip: seen, rng: seeded(i + 7) });
    assert.ok(!seen.includes(plan.blocks[0].id), `repeat after ${i + 1} swaps`);
    seen.push(plan.blocks[0].id);
  }
});

test("plan this week again from tonight around the fridge; next week only gets what's left", async () => {
  const { replanFromToday } = await import("../src/lib/bridge.js");
  const { buildFridge, reservedThisWeek, fridgeStock } = await import("../src/lib/fridge.js");
  // Bridge made yesterday (Wed) without tonight; today is Thu evening.
  const s0 = { ...base(), bridge: { ...startBridge(base(), data, { now: riga("2026-12-02", "13:00"), includeTonight: false, rng: seeded(3) }), order: { status: "sent", weekOf: "2026-11-30" } } };
  const today = THU;
  let s = { ...s0, fridge: buildFridge({ items: [{ n: "Chicken breast", u: "g", c: "Meat & poultry", seen: 600, confidence: "high" }], today }) };
  s = withSlot(s, "bridge", (v) => replanFromToday(v, data, { today, leftovers: ["Chicken breast"], rng: seeded(9) }));
  const b = s.bridge;
  assert.equal(b.range.from, today);
  assert.equal(b.order.status, "sent", "the order is kept");
  assert.ok(b.cfg.Thu.dinner > 0 && b.cfg.Thu.breakfast === 0);
  ["Mon", "Tue", "Wed"].forEach((d) => assert.equal(b.cfg[d].dinner, 0));
  const tonight = b.plan.blocks.find((x) => x.days.includes("Thu"));
  assert.ok(data.dinners.find((r) => r.id === tonight.id).time <= 30, "a quick dinner tonight");
  // This week's view counts the whole fridge; the saved fridge keeps back what this week needs for next week.
  assert.equal(fridgeStock(slotView(s, "bridge").fridge, { n: "Chicken breast", u: "g" }, today), 600);
  const reserved = reservedThisWeek(s, data, today);
  const saved = buildFridge({ items: [{ n: "Chicken breast", u: "g", c: "Meat & poultry", seen: 600, confidence: "high" }], reserved, today });
  assert.equal(saved.items[0].q, Math.max(0, 600 - Math.min(600, reserved["Chicken breast__g"]?.q || 0)));
  // withSlot never writes the bridge's full-count fridge back into the state.
  const back = withSlot({ ...s, fridge: saved }, "bridge", (v) => v);
  assert.equal(back.fridge, saved);
});
