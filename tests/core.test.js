import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadData } from "../server/data.js";
import { cfgFromCalendars } from "../src/lib/roster.js";
import { planWeek, swapInPlan } from "../src/lib/planner.js";
import { shoppingRows, buildListText, pantryAfterOrder, toBuy } from "../src/lib/shopping.js";
import { defaultState, sanitizeState } from "../src/lib/state.js";
import { DAYS, CAT_ORDER, fmtQty } from "../src/lib/constants.js";

const data = loadData();
const fixture = (f) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// The original v3 buildListText, verbatim apart from taking its inputs as arguments.
function originalListText(plan, cfg, DINNERS, BREAKFASTS) {
  const blockMult = (days) => days.reduce((s, d) => s + cfg[d].people, 0) / 2;
  const blockPortions = (days) => days.reduce((s, d) => s + cfg[d].people, 0);
  const agg = {};
  const add = (ing, mult) => {
    const key = `${ing.n}__${ing.u}`;
    if (!agg[key]) agg[key] = { ...ing, q: 0 };
    agg[key].q += ing.q * mult;
  };
  plan.blocks.forEach((b) => DINNERS.find((x) => x.id === b.id).ingredients.forEach((ing) => add(ing, blockMult(b.days))));
  plan.breakfasts.forEach((b) => BREAKFASTS.find((x) => x.id === b.id).ingredients.forEach((ing) => add(ing, blockMult(b.days))));
  const shoppingList = {};
  Object.values(agg).forEach((ing) => (shoppingList[ing.c] = shoppingList[ing.c] || []).push(ing));
  Object.values(shoppingList).forEach((arr) => arr.sort((a, b) => a.n.localeCompare(b.n)));
  const totalDinnerPortions = plan.blocks.reduce((s, b) => s + blockPortions(b.days), 0);
  const totalBfPortions = plan.breakfasts.reduce((s, b) => s + blockPortions(b.days), 0);
  const lines = [
    `Rimi list — ${plan.blocks.reduce((s, b) => s + b.days.length, 0)} dinner days (${plan.blocks.length} cooking sessions, ${totalDinnerPortions} portions)` +
      (plan.breakfasts.length ? `, ${plan.breakfasts.reduce((s, b) => s + b.days.length, 0)} breakfast days (${totalBfPortions} portions)` : ""),
    "Portions vary by day — quantities already account for it.",
    "",
  ];
  CAT_ORDER.filter((c) => shoppingList[c]).forEach((c) => {
    lines.push(c.toUpperCase());
    shoppingList[c].forEach((i) => lines.push(`• ${i.n} — ${fmtQty(i.q)} ${i.u}`));
    lines.push("");
  });
  lines.push("Staples like salt, pepper and oil are assumed at home.");
  return lines.join("\n");
}

test("rimi-list.txt is byte-identical to v3 when nothing is rounded, skipped or stocked", () => {
  const plan = { blocks: [{ days: ["Mon", "Tue"], id: "chili" }, { days: ["Wed"], id: "bolognese" }, { days: ["Thu"], id: "frittata" }], breakfasts: [{ id: "greekyogurt", days: ["Mon", "Sat"] }], snacks: [] };
  const v1cfg = Object.fromEntries(DAYS.map((d) => [d, { people: 2 }]));
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 2, breakfast: 2, snack: 0 }]));
  const state = { ...defaultState(), settings: { ...defaultState().settings, staples: [] } };
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-10-19" });
  // Daily 0.5% cottage cheese is a household line, not a recipe line. The bullet template is unchanged.
  const expected = originalListText(plan, v1cfg, data.dinners, data.breakfasts).replace(
    "DAIRY & EGGS\n",
    "DAIRY & EGGS\n• Cottage cheese 0.5% (biezpiens) — 180 g\n",
  );
  assert.equal(buildListText({ plan, cfg, rows }), expected);
});

test("a 2-day batch block with 2 dinner people each day buys twice the per-2-serving recipe quantity", () => {
  const plan = { blocks: [{ days: ["Wed", "Thu"], id: "stuffedpeppers" }], breakfasts: [], snacks: [] };
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 2, breakfast: 0, snack: 0, note: "" }]));
  const state = { ...defaultState(), settings: { ...defaultState().settings, staples: [] } };
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-12-26" });
  const recipe = data.dinners.find((r) => r.id === "stuffedpeppers");
  const peppers = recipe.ingredients.find((i) => i.n === "Bell pepper");
  const beef = recipe.ingredients.find((i) => i.n === "Beef mince");
  assert.equal(recipe.batch, true);
  assert.equal(peppers.q, 4);
  assert.equal(beef.q, 250);
  assert.equal(rows.find((r) => r.n === "Bell pepper").need, peppers.q * 2);
  assert.equal(rows.find((r) => r.n === "Beef mince").need, beef.q * 2);
});

test("staples and ticked items are left off; countable units round up", () => {
  const plan = { blocks: [{ days: ["Mon"], id: "schnitzel" }], breakfasts: [], snacks: [] };
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Mon" ? 3 : 0, breakfast: 0, snack: 0 }]));
  const state = { ...defaultState(), have: { "Breadcrumbs__g": true } };
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-10-19" });
  const text = buildListText({ plan, cfg, rows });
  assert.ok(!text.includes("Flour"), "flour is a staple");
  assert.ok(!text.includes("Breadcrumbs"), "breadcrumbs ticked as at home");
  assert.ok(text.includes("• Eggs — 2 pcs"), "1.5 eggs rounds up to 2");
  assert.ok(text.includes("• Chicken breast — 375 g"));
});

test("pantry remembers long-life leftovers and covers next week", () => {
  const plan = { blocks: [{ days: ["Mon"], id: "curry" }], breakfasts: [], snacks: [] };
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Mon" ? 2 : 0, breakfast: 0, snack: 0 }]));
  const state = defaultState();
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-10-18" });
  const rice = rows.find((r) => r.n === "Rice");
  assert.equal(rice.packs, 1);
  assert.equal(rice.leftover, 260);
  const pantry = pantryAfterOrder({ rows, pantry: {}, products: data.products, today: "2026-10-18" });
  assert.deepEqual(pantry.Rice, { at: "2026-10-18", qty: 260, u: "g" });
  assert.equal(pantry["Curry powder"].qty, null); // no pack size known -> "plenty"
  const next = shoppingRows({ plan, cfg, data, state: { ...state, pantry }, today: "2026-10-25" });
  assert.equal(next.find((r) => r.n === "Rice").haveReason, "pantry");
  assert.equal(next.find((r) => r.n === "Curry powder").haveReason, "pantry");
  assert.ok(!toBuy(next).some((r) => r.n === "Chicken breast" && r.have), "fresh meat is never assumed");
  // Long after its shelf life the pantry entry no longer counts.
  const later = shoppingRows({ plan, cfg, data, state: { ...state, pantry }, today: "2027-03-01" });
  assert.equal(later.find((r) => r.n === "Rice").have, false);
});

test("roster: week of 12 Oct 2026", () => {
  const cfg = cfgFromCalendars({ weekOf: "2026-10-12", pilot: fixture("pilot-oct-2026.json"), partner: fixture("partner-oct-2026.json") });
  const meals = Object.fromEntries(DAYS.map((d) => [d, [cfg[d].breakfast, cfg[d].snack, cfg[d].dinner]]));
  assert.deepEqual(meals, {
    Mon: [2, 0, 1], // standby at home, then evening flight to Lyon
    Tue: [1, 0, 1], // in Lyon
    Wed: [1, 0, 1],
    Thu: [1, 0, 1], // night in Brussels
    Fri: [1, 0, 2], // positioning home, back by lunch
    Sat: [1, 1, 2], // 05:50 check-in Valencia turn -> snack
    Sun: [2, 0, 2],
  });
  assert.match(cfg.Mon.note, /LYS/);
  assert.match(cfg.Sat.note, /check-in 05:50/);
});

test("roster: week of 26 Oct 2026 (Palanga nights, sim, partner night duty)", () => {
  const cfg = cfgFromCalendars({ weekOf: "2026-10-26", pilot: fixture("pilot-oct-2026.json"), partner: fixture("partner-oct-2026.json") });
  const meals = Object.fromEntries(DAYS.map((d) => [d, [cfg[d].breakfast, cfg[d].snack, cfg[d].dinner]]));
  assert.deepEqual(meals, {
    Mon: [2, 0, 2],
    Tue: [2, 0, 2],
    Wed: [2, 0, 2], // simulator, debrief ends 20:00
    Thu: [1, 1, 0], // 06:05 check-in, night in Palanga; partner on night duty
    Fri: [0, 0, 2], // wakes in Palanga; partner coming off duty
    Sat: [2, 0, 2],
    Sun: [2, 0, 2],
  });
});

test("roster: Rome layover week; partner's 08:00–20:00 duty skips dinner, not the next breakfast", () => {
  const ev = (summary, start, end, location = "") => ({ summary, location, start, end });
  const pilot = [
    ev("🕑 CHECKIN", "2026-12-14T11:20:00+02:00", "2026-12-14T12:05:00+02:00", "RIX (09:20-10:05 UTC)"),
    ev("➡ BT633", "2026-12-14T12:05:00+02:00", "2026-12-14T15:10:00+02:00", "RIX-FCO (10:05-13:10 UTC)"),
    ev(" CHECKOUT", "2026-12-14T15:10:00+02:00", "2026-12-14T15:30:00+02:00", "FCO (13:10-13:30 UTC)"),
    ev("🕑 CHECKIN", "2026-12-15T16:00:00+02:00", "2026-12-15T17:10:00+02:00", "FCO (14:00-15:10 UTC)"),
    ev("✈ BT7701", "2026-12-15T17:10:00+02:00", "2026-12-15T20:15:00+02:00", "FCO-CAI (15:10-18:15 UTC)"),
    ev("✈ BT7702", "2026-12-15T22:45:00+02:00", "2026-12-16T02:30:00+02:00", "CAI-FCO (20:45-00:30 UTC)"),
    ev(" CHECKOUT", "2026-12-16T02:30:00+02:00", "2026-12-16T02:50:00+02:00", "FCO (00:30-00:50 UTC)"),
    ev("🕑 CHECKIN", "2026-12-16T14:30:00+02:00", "2026-12-16T15:15:00+02:00", "FCO (12:30-13:15 UTC)"),
    ev("➡ BT634", "2026-12-16T15:15:00+02:00", "2026-12-16T18:20:00+02:00", "FCO-RIX (13:15-16:20 UTC)"),
    ev(" CHECKOUT", "2026-12-16T18:20:00+02:00", "2026-12-16T18:40:00+02:00", "RIX (16:20-16:40 UTC)"),
  ];
  const partner = [
    ev("Dežūra NMC", "2026-12-15T08:00:00+02:00", "2026-12-15T20:00:00+02:00"),
    ev("Dežūra NMC", "2026-12-20T20:00:00+02:00", "2026-12-21T08:00:00+02:00"),
  ];
  const cfg = cfgFromCalendars({ weekOf: "2026-12-14", pilot, partner });
  const meals = Object.fromEntries(DAYS.map((d) => [d, [cfg[d].breakfast, cfg[d].dinner]]));
  assert.deepEqual(meals, {
    Mon: [2, 1], // flies to Rome at noon, night in FCO
    Tue: [1, 0], // in Rome; partner on a day duty until 20:00
    Wed: [1, 2], // wakes in Rome (partner home for breakfast), back in Riga 18:40
    Thu: [2, 2],
    Fri: [2, 2],
    Sat: [2, 2],
    Sun: [2, 1], // partner's night duty from 20:00
  });
  assert.match(cfg.Tue.note, /Partner: on duty until 20:00/);
  assert.match(cfg.Sun.note, /Partner: night duty/);
  assert.ok(cfg.Mon.away && cfg.Tue.away && !cfg.Wed.away);
});

test("planner honours locks, never-again and snacks", () => {
  const cfg = cfgFromCalendars({ weekOf: "2026-10-12", pilot: fixture("pilot-oct-2026.json"), partner: fixture("partner-oct-2026.json") });
  const filters = { ...defaultState().filters };
  for (let seed = 1; seed < 40; seed++) {
    const plan = planWeek({ cfg, filters, data, locks: { Tue: "goulash" }, ratings: { chili: "never" }, rng: seeded(seed) });
    assert.equal(plan.blocks.find((b) => b.days.includes("Tue")).id, "goulash");
    assert.ok(!plan.blocks.some((b) => b.id === "chili"));
    assert.deepEqual(plan.snacks.flatMap((s) => s.days), ["Sat"]);
    assert.equal(plan.blocks.length, 7);
    const swapped = swapInPlan({ plan, group: "snacks", idx: 0, filters, data, rng: seeded(seed) });
    assert.notEqual(swapped.snacks[0].id, plan.snacks[0].id);
  }
});

test("v1 browser state migrates", () => {
  const s = sanitizeState({ cfg: { Mon: { dinner: true, breakfast: false, people: 3 } }, plan: { blocks: [{ days: ["Mon"], id: "chili" }], breakfasts: [] } }, data);
  assert.deepEqual([s.cfg.Mon.dinner, s.cfg.Mon.breakfast], [3, 0]);
  assert.deepEqual(s.plan.snacks, []);
  assert.equal(sanitizeState({ plan: { blocks: [{ days: ["Mon"], id: "gone" }], breakfasts: [] } }, data).plan, null);
});

test("re-syncing the same week keeps the plan unless the days changed", async () => {
  const { syncCalendar } = await import("../server/core.js");
  const events = { pilot: fixture("pilot-oct-2026.json"), partner: fixture("partner-oct-2026.json"), weekOf: "2026-10-26" };
  const first = syncCalendar(defaultState(), data, events);
  const swapped = { ...first, plan: swapInPlan({ plan: first.plan, group: "blocks", idx: 0, filters: first.filters, data }) };
  assert.deepEqual(syncCalendar(swapped, data, events).plan, swapped.plan);
  const changed = syncCalendar(swapped, data, { ...events, partner: [] }); // partner home for Thursday dinner now
  assert.ok(changed.plan.blocks.some((b) => b.days.includes("Thu")));
});

test("calendars read again through the week: hand-set days stay, calendar changes come in, a sent order isn't re-planned", async () => {
  const { syncCalendar } = await import("../server/core.js");
  const { sanitizeState } = await import("../src/lib/state.js");
  const events = { pilot: fixture("pilot-oct-2026.json"), partner: fixture("partner-oct-2026.json"), weekOf: "2026-10-26" };
  const first = syncCalendar(defaultState(), data, events);
  // Saturday set by hand (guests), then the calendars are read again unchanged: Saturday stays.
  const byHand = { ...first, cfg: { ...first.cfg, Sat: { ...first.cfg.Sat, dinner: 4 } } };
  const again = syncCalendar(sanitizeState(JSON.parse(JSON.stringify(byHand)), data), data, events);
  assert.equal(again.cfg.Sat.dinner, 4);
  // The partner's Thursday night duty disappears from her calendar: Thursday follows the calendar.
  const changed = syncCalendar(again, data, { ...events, partner: [] });
  assert.equal(changed.cfg.Thu.dinner, first.cfg.Thu.dinner + 1);
  assert.equal(changed.cfg.Sat.dinner, 4);
  // Once the order is sent, a calendar change only warns.
  const sent = { ...first, order: { status: "sent", weekOf: "2026-10-26" } };
  const later = syncCalendar(sent, data, { ...events, partner: [] });
  assert.deepEqual(later.cfg, first.cfg);
  assert.equal(later.order.status, "sent");
  assert.match(later.calendarWarnings.join(" "), /changed after the order was sent: Thu B1 D0 S1 → B1 D1 S1/);
});

test("cost estimate never counts unknown prices as free and includes the picking fee", async () => {
  const { costSummary, PICKING_FEE, TYPICAL_ITEM_PRICE } = await import("../src/lib/shopping.js");
  const rows = [
    { n: "A", c: "Pantry", buy: 1, cost: 2 },
    { n: "B", c: "Produce", buy: 1, cost: 1, costApprox: true },
    { n: "C", c: "Meat & poultry", buy: 1 },
  ];
  const s = costSummary(rows);
  assert.equal(s.total, Math.round((2 + 1 + TYPICAL_ITEM_PRICE["Meat & poultry"] + PICKING_FEE) * 100) / 100);
  assert.deepEqual([s.exact, s.approx, s.guessed, s.items], [1, 1, 1, 3]);
});

test("orders are prepared one week ahead", async () => {
  const { nextPickupSunday, defaultWeekOf } = await import("../src/lib/week.js");
  assert.equal(nextPickupSunday(new Date("2026-10-21T10:00:00Z")), "2026-10-25"); // Wednesday -> this Sunday
  assert.equal(nextPickupSunday(new Date("2026-10-24T20:00:00Z")), "2026-10-25"); // Saturday -> tomorrow
  assert.equal(nextPickupSunday(new Date("2026-10-25T06:00:00Z")), "2026-11-01"); // Sunday -> next Sunday
  assert.equal(defaultWeekOf(new Date("2026-10-25T06:00:00Z")), "2026-11-02");
});

test("pickup slot: afternoon, never before noon, manual after a night duty or when away", async () => {
  const { pickupWindow } = await import("../src/lib/pickup.js");
  const pilot = fixture("pilot-oct-2026.json");
  assert.deepEqual(pickupWindow({ date: "2026-10-25", pilot }), { date: "2026-10-25", label: "Sun 25 Oct", status: "book", from: "14:00", to: "18:00", busy: [] });
  const busyDay = [{ summary: "Lunch", start: "2026-10-25T11:00:00Z", end: "2026-10-25T13:30:00Z" }]; // 13:00–15:30 Riga (EET)
  assert.equal(pickupWindow({ date: "2026-10-25", pilot, personal: busyDay }).from, "16:00");
  const allDay = [{ summary: "Expo", start: { date: "2026-10-25" }, end: { date: "2026-10-26" } }];
  assert.equal(pickupWindow({ date: "2026-10-25", pilot, personal: allDay }).from, "14:00");
  const fullAfternoon = [{ summary: "Trip", start: "2026-10-25T09:00:00Z", end: "2026-10-25T17:00:00Z" }];
  assert.equal(pickupWindow({ date: "2026-10-25", pilot, personal: fullAfternoon }).status, "manual");
  // Mon 12 Oct evening flight landing 23:21 Riga = night duty before Tue 13 Oct.
  assert.deepEqual(pickupWindow({ date: "2026-10-13", pilot }).status, "manual");
  // Thu 29 Oct ends in Palanga: away.
  assert.match(pickupWindow({ date: "2026-10-29", pilot }).reason, /away \(PLQ\)/);
});

test("booked pickup: placed order, calendar event to create, moved slot marks it stale", async () => {
  const { markBooked, markInCalendar, calendarTodo } = await import("../server/core.js");
  const filled = { ...defaultState(), weekOf: "2026-10-26", order: { status: "filled", weekOf: "2026-10-26", result: { cartTotal: 73.53 } } };
  assert.throws(() => markBooked({ ...filled, order: { status: "none" } }, { from: "14:00", to: "16:00" }));
  assert.throws(() => markBooked(filled, { from: "16:00", to: "14:00" }));
  let s = markBooked(filled, { from: "14:00", to: "16:00", total: "73,93", orderNo: 1113273662, source: "rimi" });
  assert.equal(s.order.status, "placed");
  assert.deepEqual([s.booked.date, s.booked.from, s.booked.to, s.booked.total, s.booked.orderNo], ["2026-10-25", "14:00", "16:00", 73.93, "1113273662"]);
  assert.equal(calendarTodo(s.booked, "2026-10-24"), "create");
  s = markInCalendar(s, "evt1");
  assert.equal(calendarTodo(s.booked, "2026-10-24"), null);
  assert.equal(calendarTodo(markBooked(s, { from: "14:00", to: "16:00" }).booked, "2026-10-24"), null);
  s = markBooked(s, { from: "16:00", to: "18:00" });
  assert.equal(s.booked.orderNo, "1113273662");
  assert.equal(calendarTodo(s.booked, "2026-10-24"), "update");
  assert.equal(calendarTodo(s.booked, "2026-10-26"), null);
  assert.equal(sanitizeState(s).booked.from, "16:00");
});

test("beef is capped at two packs and other meat is left alone", () => {
  const plan = { blocks: [{ id: "stuffedpeppers", days: ["Mon", "Tue", "Wed", "Thu"] }, { id: "vistas-fileja-jogurta-un-citrusa-merce", days: ["Fri", "Sat"] }], breakfasts: [], snacks: [] };
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 2, breakfast: 0, snack: 0, note: "" }]));
  const state = { ...defaultState(), settings: { ...defaultState().settings, staples: [] } };
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-12-26" });
  const beef = rows.find((r) => r.n === "Beef mince");
  const chicken = rows.find((r) => r.n === "Chicken breast");
  assert.equal(beef.packs, 2);
  assert.equal(beef.buy, 800);
  assert.equal(chicken.packs, 2);
  assert.equal(chicken.buy, 600);
});

test("stuffed-pepper weeks buy bell peppers by piece, with a matching target weight", async () => {
  const { buildListJson } = await import("../src/lib/shopping.js");
  // Week of 28 Dec 2026: stuffed peppers Wed–Thu (4 pcs per 2 servings × 2) and 0.5 pc on Sunday.
  // 8.5 pcs rounds up to 9, and 9 × 0.25 kg = 2.25 kg. The piece count is not a weight.
  const plan = { blocks: [{ id: "stuffedpeppers", days: ["Wed", "Thu"] }, { id: "salda-kartupela-laivinas", days: ["Sun"] }], breakfasts: [], snacks: [] };
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 2, breakfast: 0, snack: 0, note: "" }]));
  const state = { ...defaultState(), settings: { ...defaultState().settings, staples: [] } };
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-12-26" });
  const pepper = buildListJson({ plan, cfg, rows, data, weekOf: "2026-12-28", today: "2026-12-26" }).items.find((i) => i.name === "Bell pepper");
  assert.equal(pepper.need.qty, 9);
  assert.equal(pepper.need.unit, "pcs");
  assert.equal(pepper.targetKg, 2.25);
  assert.notEqual(pepper.targetKg, pepper.need.qty);
});

test("loose produce counted in pieces gets a realistic target weight", async () => {
  const { buildListJson } = await import("../src/lib/shopping.js");
  const data = loadData();
  const plan = { blocks: [{ id: "curry", days: ["Fri", "Sat"] }, { id: "quesadilla", days: ["Sun"] }], breakfasts: [], snacks: [] };
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 2, breakfast: 0, snack: 0, note: "" }]));
  const state = { ...defaultState(), settings: { ...defaultState().settings, staples: [] } };
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-10-19" });
  const pepper = buildListJson({ plan, cfg, rows, data, weekOf: "2026-10-26", today: "2026-10-19" }).items.find((i) => i.name === "Bell pepper");
  assert.equal(pepper.need.qty, 3);
  assert.equal(pepper.targetKg, 0.75);
});

test("diet: avoided and pilot-only ingredients, vegetarian minimum, weekly extras", async () => {
  const { dietAllows, termMatches, sanitizeDiet } = await import("../src/lib/diet.js");
  const { planWeek, swapInPlan } = await import("../src/lib/planner.js");
  const diet = sanitizeDiet({ avoid: ["pork", "chicken thighs", "sausages"], mineOnly: ["banana", "prosciutto"], minVeg: 2, highProtein: true, extras: [{ n: "Prosciutto", q: 80, u: "g", c: "Meat & poultry", on: true }] });
  assert.ok(termMatches("chicken thighs", "Chicken thighs") && termMatches("pork", "Beef & pork mince") && !termMatches("pork", "Chicken breast"));
  const fake = (n) => ({ ingredients: [{ n, q: 1, u: "g", c: "Meat & poultry" }] });
  assert.ok(!dietAllows(fake("Fresh sausages (kupati)"), diet));
  assert.ok(!dietAllows(fake("Banana"), diet) && dietAllows(fake("Banana"), diet, { shared: false }));

  const data = loadData();
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 2, breakfast: 2, snack: d === "Thu" ? 1 : 0, note: "" }]));
  const filters = { vegOnly: false, quickOnly: false, mealPrep: false, prepSize: 2, lessWaste: false };
  for (let seed = 1; seed <= 30; seed++) {
    const plan = planWeek({ cfg, filters, data, diet, rng: seeded(seed) });
    const recipe = (lib, id) => data[lib].find((r) => r.id === id);
    const vegDays = plan.blocks.filter((b) => recipe("dinners", b.id).veg).reduce((n, b) => n + b.days.length, 0);
    assert.ok(vegDays >= 2, `seed ${seed}: ${vegDays} vegetarian days`);
    plan.blocks.forEach((b) => assert.ok(dietAllows(recipe("dinners", b.id), diet), `seed ${seed}: ${b.id}`));
    plan.breakfasts.forEach((b) => assert.ok(dietAllows(recipe("breakfasts", b.id), diet), `seed ${seed}: ${b.id}`));
    // Swapping away a vegetarian dinner never drops the week below the minimum.
    const idx = plan.blocks.findIndex((b) => recipe("dinners", b.id).veg);
    const swapped = swapInPlan({ plan, group: "blocks", idx, filters, data, diet, rng: seeded(seed + 100) });
    assert.ok(swapped.blocks.filter((b) => recipe("dinners", b.id).veg).reduce((n, b) => n + b.days.length, 0) >= 2);
  }
  const plan = { blocks: [{ days: ["Mon"], id: "curry" }], breakfasts: [], snacks: [] };
  const state = { ...defaultState(), settings: { ...defaultState().settings, diet } };
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-10-19" });
  const ham = rows.find((r) => r.n === "Prosciutto");
  assert.ok(ham && ham.extra && ham.buy === 80);
});

test("an order keeps the recipes it was bought for; library edits apply to later weeks", async () => {
  const { approve } = await import("../server/core.js");
  const { weekData } = await import("../src/lib/snapshot.js");
  const data = loadData();
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Mon" ? 2 : 0, breakfast: 0, snack: 0, note: "" }]));
  const s = { ...defaultState(), weekOf: "2026-10-26", cfg, plan: { blocks: [{ days: ["Mon"], id: "curry" }], breakfasts: [], snacks: [] } };
  const sent = approve(s, data);
  assert.equal(sent.order.recipes.dinners[0].id, "curry");
  // The library changes after the order was sent...
  const edited = { ...data, dinners: data.dinners.map((r) => (r.id === "curry" ? { ...r, name: "Changed curry", ingredients: [{ n: "Tofu", q: 1, u: "g", c: "Pantry" }] } : r)) };
  // ...but this week still sees the saved recipe, and a new week sees the edit.
  assert.equal(weekData(edited, sent).dinners.find((r) => r.id === "curry").name, data.dinners.find((r) => r.id === "curry").name);
  assert.equal(weekData(edited, { ...sent, weekOf: "2026-11-02" }).dinners.find((r) => r.id === "curry").name, "Changed curry");
});

test("cooking week: planning ahead keeps it, made-instead swaps days, groceries still add up", async () => {
  const { changeWeek, weekFor, madeInstead, sanitizeCooking } = await import("../src/lib/cooking.js");
  const { syncCalendar } = await import("../server/core.js");
  const data = loadData();
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 2, breakfast: 2, snack: 0, note: "" }]));
  const plan = {
    blocks: [{ days: ["Mon", "Tue"], id: "meatballs" }, { days: ["Wed"], id: "traybake" }, { days: ["Thu"], id: "frittata" }, { days: ["Fri", "Sat"], id: "curry" }, { days: ["Sun"], id: "quesadilla" }],
    breakfasts: [{ id: "biezpiens_savory", days: ["Mon", "Thu"] }, { id: "omelette", days: ["Tue", "Sat"] }, { id: "proteinporridge", days: ["Wed", "Sun"] }],
    snacks: [],
  };
  const s = { ...defaultState(), weekOf: "2026-10-26", cfg, plan };

  // Planning the week after moves this one to state.cooking; it is still "this week" on Monday.
  const moved = syncCalendar(s, data, { pilot: [], partner: [], personal: [], weekOf: "2026-11-02", today: "2026-10-26" });
  assert.equal(moved.weekOf, "2026-11-02");
  assert.equal(moved.cooking.weekOf, "2026-10-26");
  assert.deepEqual(moved.cooking.plan, plan);
  assert.equal(weekFor(moved, "2026-10-27").key, "cooking");
  assert.equal(weekFor(moved, "2026-11-03").key, "main");
  assert.equal(sanitizeCooking(moved.cooking, "2026-11-02"), null, "dropped once the week is over");
  // Going back to it restores it as the main plan.
  assert.deepEqual(changeWeek(moved, data, "2026-10-26", "2026-10-26").plan, plan);

  // Omelette made on Monday instead of biezpiens: the two swap days.
  const b = madeInstead(plan, "breakfasts", "Mon", "omelette").breakfasts;
  assert.deepEqual(b.find((e) => e.id === "omelette").days, ["Mon", "Sat"]);
  assert.deepEqual(b.find((e) => e.id === "biezpiens_savory").days, ["Tue", "Thu"]);
  const before = buildListText({ plan, cfg, rows: shoppingRows({ plan, cfg, data, state: defaultState(), today: "2026-10-19" }) });
  const p2 = { ...plan, breakfasts: b };
  assert.equal(buildListText({ plan: p2, cfg, rows: shoppingRows({ plan: p2, cfg, data, state: defaultState(), today: "2026-10-19" }) }), before);
  // Dinners trade whole sessions of the same length only.
  const d = madeInstead(plan, "blocks", "Wed", "frittata").blocks;
  assert.equal(d.find((e) => e.days[0] === "Wed").id, "frittata");
  assert.equal(madeInstead(plan, "blocks", "Wed", "curry"), plan);
});

test("Thursday 31 Dec can start next week without dropping the cooking week or its order", async () => {
  const { nextPickupSunday, defaultWeekOf } = await import("../src/lib/week.js");
  const { beginNextWeek, weekFor } = await import("../src/lib/cooking.js");
  const { weekSwitchTabs, cookingLead, homeMode, screenMode } = await import("../src/lib/home.js");
  const thu = new Date("2026-12-31T12:00:00+02:00");
  assert.equal(nextPickupSunday(thu), "2027-01-03");
  assert.equal(defaultWeekOf(thu), "2027-01-04");

  const data = loadData();
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 2, breakfast: 2, snack: 0, note: "" }]));
  const plan = {
    blocks: [{ days: ["Mon", "Tue"], id: "meatballs" }, { days: ["Wed"], id: "traybake" }, { days: ["Thu"], id: "frittata" }, { days: ["Fri", "Sat"], id: "curry" }, { days: ["Sun"], id: "quesadilla" }],
    breakfasts: [{ id: "omelette", days: ["Mon", "Thu"] }],
    snacks: [],
  };
  const order = { status: "placed", weekOf: "2026-12-28", recipes: { dinners: [], breakfasts: [], snacks: [] } };
  const s = { ...defaultState(), weekOf: "2026-12-28", cfg, plan, order };

  // The cooking screen used to hide the week switch until next week was already planned.
  assert.equal(homeMode(s, "2026-12-31"), "cooking");
  assert.equal(weekFor(s, "2026-12-31").key, "main");
  const { coversToday } = await import("../src/lib/bridge.js");
  assert.equal(coversToday(s, "2026-12-31"), "main");
  assert.deepEqual(weekSwitchTabs(s, "2026-12-31"), [["this", "This week"], ["next", "Next week · 4 Jan"]]);
  assert.equal(cookingLead("cooking", { tabs: true, shownTab: "next" }), false);
  assert.equal(screenMode(s, "2026-12-31", "next"), "cooking");

  const moved = beginNextWeek(s, data, "2026-12-31");
  assert.equal(moved.weekOf, "2027-01-04");
  assert.equal(moved.cooking.weekOf, "2026-12-28");
  assert.deepEqual(moved.cooking.plan, plan);
  assert.equal(moved.order.status, "placed");
  assert.equal(moved.order.weekOf, "2026-12-28");
  assert.equal(weekFor(moved, "2026-12-31").key, "cooking");
  assert.equal(coversToday(moved, "2026-12-31"), "main");
  assert.equal(homeMode(moved, "2026-12-31"), "planning");
  assert.equal(screenMode(moved, "2026-12-31", "next"), "planning");
  assert.deepEqual(weekSwitchTabs(moved, "2026-12-31"), [["this", "This week"], ["next", "Next week · 4 Jan"]]);
});

test("fridge leftovers come off next week's list, minus what this week still needs", async () => {
  const { buildFridge, reservedThisWeek, fridgeStock } = await import("../src/lib/fridge.js");
  const data = loadData();
  // Next week: curry Mon (2 people) needs chicken breast 250 g, coconut milk 400 ml, 1 bell pepper...
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Mon" ? 2 : 0, breakfast: 0, snack: 0, note: "" }]));
  const plan = { blocks: [{ days: ["Mon"], id: "curry" }], breakfasts: [], snacks: [] };
  // This week (being cooked): quesadilla tonight (Sun 1 Nov) needs 220 g chicken breast and 1 bell pepper.
  const cookCfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Sun" ? 2 : 0, breakfast: 0, snack: 0, note: "" }]));
  const cooking = { weekOf: "2026-10-26", cfg: cookCfg, plan: { blocks: [{ days: ["Sun"], id: "quesadilla" }], breakfasts: [], snacks: [] }, recipes: { dinners: [], breakfasts: [], snacks: [] } };
  const base = { ...defaultState(), weekOf: "2026-11-02", cfg, plan, cooking, settings: { ...defaultState().settings, staples: [] } };

  const reserved = reservedThisWeek(base, data, "2026-11-01");
  assert.equal(reserved["Chicken breast__g"].q, 220);
  assert.match(reserved["Chicken breast__g"].for[0], /tonight/);

  const fridge = buildFridge({
    items: [
      { n: "Chicken breast", u: "g", c: "Meat & poultry", seen: 400, confidence: "high", useSoon: false, note: "" },
      { n: "Bell pepper", u: "pcs", c: "Produce", seen: 3, confidence: "high", useSoon: false, note: "" },
      { n: "Coconut milk", u: "ml", c: "Pantry", seen: 400, confidence: "high", useSoon: false, note: "" },
    ],
    reserved,
    today: "2026-11-01",
  });
  assert.equal(fridge.items.find((i) => i.n === "Chicken breast").q, 180, "400 seen - 220 for tonight");
  assert.equal(fridge.items.find((i) => i.n === "Bell pepper").q, 2);

  const rows = shoppingRows({ plan, cfg, data, state: { ...base, fridge }, today: "2026-11-01" });
  const row = (n) => rows.find((r) => r.n === n);
  assert.equal(row("Chicken breast").buy, 70, "need 250, 180 in the fridge");
  assert.equal(row("Coconut milk").haveReason, "fridge");
  assert.equal(row("Bell pepper").buy, 0);
  // A week later the fridge check no longer counts.
  assert.equal(fridgeStock(fridge, { n: "Chicken breast", u: "g" }, "2026-11-09"), 0);
  // Marking tonight's dinner as made releases what it reserved.
  assert.deepEqual(reservedThisWeek({ ...base, made: { "2026-11-01": { dinner: "quesadilla" } } }, data, "2026-11-01"), {});
});

test("recipe tweaks: − / + and swaps change future lists, not a sent order", async () => {
  const { applyTweaks, setTweak, resetTweak, stepped, alternativesFor } = await import("../src/lib/tweaks.js");
  const { approve } = await import("../server/core.js");
  const { weekData } = await import("../src/lib/snapshot.js");
  const data = loadData();
  const soup = data.dinners.find((r) => r.id === "chickensoup");
  const chicken = soup.ingredients.find((i) => i.n === "Chicken breast");
  // Shown for 4 portions (mult 2): 500 g; minus steps to 450 g shown = 225 g per 2 servings.
  assert.equal(stepped(500, "g", -1, 2), 225);
  assert.equal(stepped(500, "g", 1, 2), 275);
  assert.equal(stepped(2, "pcs", 1, 1), 3);
  let tweaks = setTweak({}, soup, chicken, { q: 225 });
  tweaks = setTweak(tweaks, soup, soup.ingredients.find((i) => i.n === "Soup noodles"), { off: true });
  const alt = alternativesFor(chicken, data, { avoid: ["pork"], mineOnly: [] });
  assert.ok(alt.some((a) => a.n === "Turkey mince") && !alt.some((a) => /pork/i.test(a.n)));
  tweaks = setTweak(tweaks, data.dinners.find((r) => r.id === "curry"), data.dinners.find((r) => r.id === "curry").ingredients[0], { to: { n: "Turkey mince", u: "g", c: "Meat & poultry" } });
  const tuned = applyTweaks(data, tweaks);
  const tSoup = tuned.dinners.find((r) => r.id === "chickensoup");
  assert.equal(tSoup.ingredients.find((i) => i.n === "Chicken breast").q, 225);
  assert.ok(!tSoup.ingredients.some((i) => i.n === "Soup noodles"));
  assert.equal(tuned.dinners.find((r) => r.id === "curry").ingredients[0].n, "Turkey mince");
  // Back to the recipe's own amount clears the tweak.
  assert.deepEqual(resetTweak(setTweak({}, soup, chicken, { q: 225 }), soup, chicken), {});

  // A plan sent with tweaks keeps them; tweaking again afterwards doesn't change that order.
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Mon" ? 2 : 0, breakfast: 0, snack: 0, note: "" }]));
  const s = { ...defaultState(), weekOf: "2026-11-02", cfg, tweaks, plan: { blocks: [{ days: ["Mon"], id: "chickensoup" }], breakfasts: [], snacks: [] } };
  const sent = approve(s, data);
  assert.ok(sent.order.text.includes("• Chicken breast — 225 g"));
  assert.ok(!sent.order.text.includes("Soup noodles"));
  const later = applyTweaks(data, setTweak(tweaks, soup, chicken, { q: 400 }));
  assert.equal(weekData(later, sent).dinners.find((r) => r.id === "chickensoup").ingredients.find((i) => i.n === "Chicken breast").q, 225);
});

test("recipe tweaks: removing with × and adding your own ingredient reach the list", async () => {
  const { applyTweaks, setTweak, addIngredient, updateAdded, removeAdded, sanitizeTweaks } = await import("../src/lib/tweaks.js");
  const data = loadData();
  const soup = data.dinners.find((r) => r.id === "chickensoup");
  let t = setTweak({}, soup, soup.ingredients.find((i) => i.n === "Celery"), { off: true });
  t = addIngredient(t, soup, { n: "Lemon", q: 1, u: "pcs", c: "Produce" });
  t = addIngredient(t, soup, { n: "Ginger shots", q: 2, u: "pcs", c: "Pantry" });
  t = updateAdded(t, soup, 0, { q: 2 });
  t = removeAdded(t, soup, 1);
  t = sanitizeTweaks(JSON.parse(JSON.stringify(t)));
  const tuned = applyTweaks(data, t).dinners.find((r) => r.id === "chickensoup");
  assert.ok(!tuned.ingredients.some((i) => i.n === "Celery"));
  assert.deepEqual(tuned.ingredients.at(-1), { n: "Lemon", q: 2, u: "pcs", c: "Produce" });
  assert.ok(!tuned.ingredients.some((i) => i.n === "Ginger shots"));
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Fri" ? 2 : 0, breakfast: 0, snack: 0, note: "" }]));
  const plan = { blocks: [{ days: ["Fri"], id: "chickensoup" }], breakfasts: [], snacks: [] };
  const text = buildListText({ plan, cfg, rows: shoppingRows({ plan, cfg, data: applyTweaks(data, t), state: { ...defaultState(), settings: { ...defaultState().settings, staples: [] } }, today: "2026-11-01" }) });
  assert.ok(text.includes("• Lemon — 2 pcs") && !text.includes("Celery"));
});

test("weekly extras: bananas skip layover weeks; yoghurts ask for variety; breads carry preferred loaves", async () => {
  const { buildListJson } = await import("../src/lib/shopping.js");
  const { sanitizeDiet } = await import("../src/lib/diet.js");
  const data = loadData();
  const diet = sanitizeDiet({ extras: [
    { n: "Protein yoghurt or pudding", q: 6, u: "pcs", c: "Dairy & eggs", on: true },
    { n: "Banana", q: 4, u: "pcs", c: "Produce", on: true, skipAway: true },
  ] });
  const state = { ...defaultState(), settings: { ...defaultState().settings, diet, staples: [] } };
  const plan = { blocks: [{ days: ["Mon"], id: "chickensoup" }], breakfasts: [], snacks: [] };
  const home = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Mon" ? 2 : 0, breakfast: 0, snack: 0, note: "" }]));
  const items = (cfg) => buildListJson({ plan, cfg, rows: shoppingRows({ plan, cfg, data, state, today: "2026-11-08" }), data, weekOf: "2026-11-09", today: "2026-11-08" }).items;
  const atHome = items(home);
  const banana = atHome.find((i) => i.name === "Banana");
  assert.equal(banana.need.qty, 4);
  assert.equal(banana.targetKg, 0.72);
  assert.equal(atHome.find((i) => i.name === "Protein yoghurt or pudding").variety, 6);
  assert.equal(atHome.find((i) => i.name === "Rye bread (rupjmaize)").preferred.length, 3);
  assert.match(atHome.find((i) => i.name === "Eggs")?.note || data.products.Eggs.note, /free-range/i);
  // Three or more nights away on layovers: no bananas that week.
  const layovers = { ...home, Tue: { ...home.Tue, away: true }, Wed: { ...home.Wed, away: true }, Thu: { ...home.Thu, away: true } };
  assert.ok(!items(layovers).some((i) => i.name === "Banana"));
  assert.ok(items({ ...home, Tue: { ...home.Tue, away: true } }).some((i) => i.name === "Banana"), "one night away keeps them");
});

test("share text: a readable brief with rules, search terms and preferred breads; txt format untouched", async () => {
  const { buildShareText } = await import("../src/lib/shopping.js");
  const data = loadData();
  const plan = { blocks: [{ days: ["Mon"], id: "chickensoup" }], breakfasts: [{ id: "omelette", days: ["Tue"] }], snacks: [] };
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Mon" ? 2 : 0, breakfast: d === "Tue" ? 2 : 0, snack: 0, note: "" }]));
  const state = { ...defaultState(), settings: { ...defaultState().settings, staples: [] } };
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-11-08" });
  const text = buildShareText({ rows, weekOf: "2026-11-16", pickup: { status: "book", date: "2026-11-15", from: "14:00", to: "18:00" } });
  assert.match(text, /No fish or seafood/);
  assert.match(text, /free-range only/);
  assert.match(text, /• Chicken breast — 200 g \(search "vistas fileja"|• Chicken breast — 200 g/);
  assert.match(text, /one of: Rudzu maize Latvijas graudu ar sēklām 390g/);
  assert.match(text, /Preferred pickup: Sun 15 Nov, 14:00–18:00/);
});

test("assistant by email: an emailed order is 'sent' and carries the brief; booking still works", async () => {
  const { approve, markEmailed, markBooked } = await import("../server/core.js");
  const data = loadData();
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Mon" ? 2 : 0, breakfast: 0, snack: 0, note: "" }]));
  const s = sanitizeState({ ...defaultState(), weekOf: "2026-11-16", cfg, plan: { blocks: [{ days: ["Mon"], id: "curry" }], breakfasts: [], snacks: [] }, settings: { ...defaultState().settings, assistant: { via: "email", email: "bot@example.com" } } });
  assert.deepEqual(s.settings.assistant, { via: "email", email: "bot@example.com" });
  const a = approve(s, data);
  assert.match(a.order.brief, /Household rules/);
  const sent = markEmailed(a, "bot@example.com");
  assert.equal(sent.order.status, "sent");
  assert.equal(markBooked(sent, { from: "14:00", to: "16:00", source: "rimi" }).order.status, "placed");
  assert.deepEqual(sanitizeState({ ...defaultState(), settings: { assistant: { via: "email", email: "" } } }).settings.assistant, { via: "claude", email: "" });
});

test("cottage cheese: 0.5% for daily use, 9% only when pancakes are planned", () => {
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: 2, breakfast: 2, snack: 0, note: "" }]));
  const state = { ...defaultState(), settings: { ...defaultState().settings, staples: [] } };
  const pancakes = { blocks: [], breakfasts: [{ id: "biezpiens_pancakes", days: ["Mon", "Thu", "Sun"] }], snacks: [] };
  const pancakeRows = shoppingRows({ plan: pancakes, cfg, data, state, today: "2026-12-26" });
  const daily = pancakeRows.find((r) => r.n === "Cottage cheese 0.5% (biezpiens)");
  const rich = pancakeRows.find((r) => r.n === "Cottage cheese 9% (biezpiens)");
  assert.equal(daily.buy, 180);
  assert.equal(daily.packs, 1);
  assert.equal(daily.product.lv, "vājpiena biezpiens 0,5%");
  assert.equal(rich.buy, 750);
  assert.equal(rich.packs, 5);
  assert.equal(rich.product.lv, "biezpiens 9%");

  const savory = { blocks: [{ days: ["Mon"], id: "biezpienslasagne" }], breakfasts: [{ id: "biezpiens_savory", days: ["Tue"] }], snacks: [] };
  const savoryRows = shoppingRows({ plan: savory, cfg, data, state, today: "2026-12-26" });
  assert.equal(savoryRows.find((r) => r.n === "Cottage cheese 0.5% (biezpiens)").buy, 550);
  assert.equal(savoryRows.find((r) => r.n === "Cottage cheese 9% (biezpiens)"), undefined);

  const generic = {
    products: data.products,
    dinners: [{ id: "old", ingredients: [{ n: "Cottage cheese (biezpiens)", q: 600, u: "g", c: "Dairy & eggs" }] }],
    breakfasts: [],
    snacks: [],
  };
  const genericRows = shoppingRows({ plan: { blocks: [{ days: ["Mon"], id: "old" }], breakfasts: [], snacks: [] }, cfg, data: generic, state, today: "2026-12-26" });
  assert.equal(genericRows.find((r) => r.n === "Cottage cheese 0.5% (biezpiens)").buy, 600);
  assert.equal(genericRows.find((r) => r.n === "Cottage cheese 9% (biezpiens)"), undefined);
  assert.equal(genericRows.find((r) => r.n === "Cottage cheese (biezpiens)"), undefined);
});

test("household favourites: frozen broccoli, curry powder, two cottage cheeses, the snack basket", async () => {
  const { buildShareText, buildListJson } = await import("../src/lib/shopping.js");
  const all = [...data.dinners, ...data.breakfasts, ...data.snacks].flatMap((r) => r.ingredients.map((i) => i.n));
  for (const gone of ["Broccoli", "Curry paste", "Cottage cheese (biezpiens)"]) assert.ok(!all.includes(gone), `${gone} is gone`);
  assert.equal(data.breakfasts.find((r) => r.id === "biezpiens_pancakes").ingredients[0].n, "Cottage cheese 9% (biezpiens)");
  const plan = { blocks: [{ days: ["Mon"], id: "curry" }], breakfasts: [], snacks: [] };
  const cfg = Object.fromEntries(DAYS.map((d) => [d, { dinner: d === "Mon" ? 2 : 0, breakfast: 0, snack: 0 }]));
  const state = { ...defaultState(), settings: { ...defaultState().settings, diet: { ...defaultState().settings.diet, extras: [{ n: "Protein yoghurt or pudding", q: 7, u: "pcs", c: "Dairy & eggs", on: true }, { n: "Apple", q: 5, u: "pcs", c: "Produce", on: true }] } } };
  const rows = shoppingRows({ plan, cfg, data, state, today: "2026-12-05" });
  const brief = buildShareText({ rows, weekOf: "2026-12-07", pickup: null });
  assert.match(brief, /our favourites: Fit protein yoghurt, blueberry \/ Fit! protein pudding, vanilla 150 g ×2 \//);
  assert.match(brief, /never a ready-made curry sauce or paste/);
  assert.match(brief, /Apple — 5 pcs \(search "āboli royal gala"; loose, about 1 kg;/);
  const json = buildListJson({ plan, cfg, rows, data, weekOf: "2026-12-07", today: "2026-12-05", pickup: null });
  assert.equal(json.items.find((i) => i.name === "Protein yoghurt or pudding").favourites.length, 6);
});

test("expanded tap targets stay on their own control", () => {
  const css = fs.readFileSync(new URL("../src/app.css", import.meta.url), "utf8");
  assert.match(css, /\.hit\s*\{[^}]*position:\s*relative/);
  assert.match(css, /\.hit::after\s*\{[^}]*position:\s*absolute/);
  assert.match(css, /\.scan-card input\[type="file"\]\s*\{[^}]*inset:\s*0/);
  assert.match(css, /\.scan-card input\[type="file"\]\s*\{[^}]*clip:\s*auto/);
});
