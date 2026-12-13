#!/usr/bin/env node
// Command line for Cowork scheduled tasks (and you). Works on the same state file as the server.
//
//   node scripts/galds.js status
//   node scripts/galds.js week [--week 2026-10-26]   which week to plan and the calendar range to fetch
//   node scripts/galds.js calendar --pilot pilot.json --partner partner.json [--personal personal.json] [--week 2026-10-26]
//   node scripts/galds.js export <dir>          write rimi-list.txt + rimi-list.json for the approved order
//   node scripts/galds.js filling               mark the order as being filled
//   node scripts/galds.js result <rimi-cart.json>
//   node scripts/galds.js fail "<message>"
//   node scripts/galds.js booked --from 14:00 --to 16:00 [--date 2026-10-25] [--total 73.93] [--order 1113273662] [--place "..."] [--source rimi]
//   node scripts/galds.js in-calendar <eventId>   the booked pickup is in Google Calendar
//   node scripts/galds.js sync [--week 2026-12-07]   read the calendar links (Settings) and plan the week
//   node scripts/galds.js bridge [--tonight yes|no] [--no-basics]   "food from tonight": an order for the rest of this week
//   node scripts/galds.js receipts <invoice.pdf>…   import Rimi receipts: prices paid, spend and the usual buys
//
// Two orders can be open: the regular week and a "food from tonight" bridge (src/lib/slots.js). Order commands
// work on the one that needs attention first (status shows it as "slot"); pass --slot main|bridge to choose.
import fs from "node:fs";
import path from "node:path";
import { readState, updateState } from "../server/store.js";
import { syncCalendar, startFilling, applyResult, failOrder, markBooked, markInCalendar, calendarTodo, startBridgeIn } from "../server/core.js";
import { withSlot, slotView, focusSlot, slotOf, pickupDayOf } from "../src/lib/slots.js";
import { mondayOf, todayIso } from "../src/lib/week.js";
import { DAYS } from "../src/lib/constants.js";
import { addDays, dayDate, defaultWeekOf, fmtDay } from "../src/lib/week.js";

const [cmd, ...args] = process.argv.slice(2);
// Instant fills (server/fill.js) set GALDS_NOTIFY=1: tell the phones how it went. Scheduled Cowork runs notify themselves.
const notify = async (body) => {
  if (process.env.GALDS_NOTIFY !== "1") return;
  const { sendPush } = await import("../server/push.js");
  await sendPush({ title: "Galds", body });
};
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const readJson = (file) => (file ? JSON.parse(fs.readFileSync(file, "utf8")) : []);
const slotFor = (s) => (flag("slot") ? slotOf(flag("slot")) : focusSlot(s));
const onSlot = (fn) => updateState((st, data) => withSlot(st, slotFor(st), (v) => fn(v, data)));
const out = (x) => console.log(typeof x === "string" ? x : JSON.stringify(x, null, 2));

function summary(state, slot = "main") {
  state = slotView(state, slot);
  const days = DAYS.map((d) => {
    const c = state.cfg[d];
    const meals = [c.breakfast && `B${c.breakfast}`, c.snack && `S${c.snack}`, c.dinner && `D${c.dinner}`].filter(Boolean).join(" ") || "—";
    return `${d} ${fmtDay(dayDate(state.weekOf, d))}: ${meals}${c.note ? `  (${c.note})` : ""}`;
  });
  return {
    slot,
    weekOf: state.weekOf,
    ...(state.range ? { range: state.range } : {}),
    order: state.order.status,
    orderWeekOf: state.order.weekOf,
    hasPlan: !!state.plan,
    pickup: { ...(state.pickup || {}), date: pickupDayOf(state) },
    booked: state.booked,
    calendarTodo: calendarTodo(state.booked),
    days,
  };
}

try {
  if (cmd === "status") {
    const st = readState();
    const slot = slotFor(st);
    const s = slotView(st, slot);
    const other = slot === "bridge" ? "main" : st.bridge ? "bridge" : null;
    out({ ...summary(st, slot), approvedAt: s.order.approvedAt, fillingAt: s.order.fillingAt, error: s.order.error, result: s.order.result, ...(other ? { otherOrder: { slot: other, order: slotView(st, other).order.status, pickupDate: pickupDayOf(slotView(st, other)) } } : {}) });
  } else if (cmd === "week") {
    // Which week to read the calendars for:
    //   --week <monday>  that week;
    //   --auto           the week the app is planning (re-read through the week), moving on to the next one
    //                    once its order is placed in Rimi or the planned week has begun;
    //   (nothing)        the next week to order (defaultWeekOf).
    // Fetch from four days early so a trip or night duty that started before Monday is known; with --auto, also
    // from this week's Monday, so "food from tonight" orders get this week's days too.
    const st = readState();
    const today = todayIso();
    const monday = mondayOf(today);
    const placed = st.order?.weekOf === st.weekOf && st.order.status === "placed";
    const auto = args.includes("--auto");
    const weekOf = flag("week") || (auto && st.weekOf > monday && !placed ? st.weekOf : defaultWeekOf());
    const from = auto && monday < weekOf ? monday : weekOf;
    out({ weekOf, pickupDate: addDays(weekOf, -1), fetchFrom: `${addDays(from, -4)}T00:00:00`, fetchTo: `${addDays(weekOf, 7)}T00:00:00` });
  } else if (cmd === "calendar") {
    const s = updateState((st, data) => syncCalendar(st, data, { pilot: readJson(flag("pilot")), partner: readJson(flag("partner")), personal: readJson(flag("personal")), weekOf: flag("week") }));
    out(summary(s));
  } else if (cmd === "export") {
    const dir = args[0];
    if (!dir) throw new Error("Usage: export <dir>");
    const st = readState();
    const s = slotView(st, slotFor(st));
    if (!["approved", "filling"].includes(s.order.status)) throw new Error(`Order is "${s.order.status}", nothing approved to export`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "rimi-list.txt"), s.order.text);
    fs.writeFileSync(path.join(dir, "rimi-list.json"), JSON.stringify(s.order.json, null, 2));
    out({ wrote: [path.join(dir, "rimi-list.txt"), path.join(dir, "rimi-list.json")], items: s.order.json.items.length });
  } else if (cmd === "filling") {
    const st = onSlot((v) => startFilling(v));
    out({ order: slotView(st, slotFor(st)).order.status });
  } else if (cmd === "result") {
    const st0 = readState();
    const slot = slotFor(st0);
    const s = slotView(updateState((st, data) => withSlot(st, slot, (v) => applyResult(v, data, readJson(args[0])))), slot);
    out({ order: s.order.status, result: s.order.result });
    const r = s.order.result || {};
    const total = typeof r.cartTotal === "number" ? ` — ${r.cartTotal.toFixed(2).replace(".", ",")} €` : "";
    const code = r.discountCode ? ` Code ${r.discountCode}${r.discount ? ` saved ${r.discount.toFixed(2).replace(".", ",")} €` : ""}.` : "";
    const missing = r.notFound?.length ? ` ${r.notFound.length} item${r.notFound.length > 1 ? "s" : ""} missing.` : "";
    await notify(`Rimi cart ready${total}.${code}${missing} ${r.suggestedSlot ? `Suggested pickup ${r.suggestedSlot} — book it and pay in Rimi.` : "Choose a pickup slot and pay in Rimi."}`);
  } else if (cmd === "fail") {
    const msg = args.filter((a, i) => a !== "--slot" && args[i - 1] !== "--slot").join(" ") || "Unknown error";
    const st0 = readState();
    const slot = slotFor(st0);
    out({ order: slotView(updateState((st) => withSlot(st, slot, (v) => failOrder(v, msg))), slot).order.status });
    await notify(`Couldn't fill the Rimi cart — ${msg}`);
  } else if (cmd === "booked") {
    // The order whose pickup day matches --date (a bridge picked up today vs the regular Sunday one).
    const st0 = readState();
    const date = flag("date");
    const bySlot = ["bridge", "main"].find((k) => (k === "main" || st0.bridge) && date && pickupDayOf(slotView(st0, k)) === date && !["none", "filling"].includes(slotView(st0, k).order.status));
    const slot = flag("slot") ? slotOf(flag("slot")) : bySlot || focusSlot(st0);
    const s = updateState((st) =>
      withSlot(st, slot, (v) => markBooked(v, { date, from: flag("from"), to: flag("to"), total: flag("total"), orderNo: flag("order"), place: flag("place"), source: flag("source") || "rimi" }))
    );
    out({ order: s.order.status, booked: s.booked, calendarTodo: calendarTodo(s.booked) });
  } else if (cmd === "sync") {
    const { syncFromLinks } = await import("../server/calendars.js");
    out(summary(await syncFromLinks(flag("week") || defaultWeekOf())));
  } else if (cmd === "bridge") {
    const { thisWeekCfg } = await import("../server/calendars.js");
    const st0 = readState();
    const calendarCfg = await thisWeekCfg(mondayOf(todayIso()), st0.settings).catch(() => null);
    const t = flag("tonight");
    const s = updateState((st, data) => startBridgeIn(st, data, { includeTonight: t === undefined ? undefined : t === "yes", emergency: !args.includes("--no-basics"), calendarCfg }));
    out(summary(s, "bridge"));
  } else if (cmd === "receipts") {
    const files = args.filter((a) => !a.startsWith("--"));
    if (!files.length) throw new Error("Usage: galds receipts <invoice.pdf>…");
    const { importReceiptFiles } = await import("../server/receipts.js");
    const { state, ...r } = await importReceiptFiles(files.map((f) => path.resolve(f)));
    out({ ...r, usual: (state?.purchases?.usual || []).map((u) => `${u.times}/${u.of} ${u.n || u.name}`) });
  } else if (cmd === "in-calendar") {
    out({ booked: updateState((s) => markInCalendar(s, args[0])).booked });
  } else {
    out("Commands: status | week | calendar --pilot f --partner f [--week YYYY-MM-DD] | sync [--week] | bridge [--tonight yes|no] [--no-basics] | export <dir> | filling | result <file> | fail <msg> | booked --from HH:MM --to HH:MM [--date] [--total] [--order] [--place] | in-calendar <eventId>  (order commands take --slot main|bridge)");
    process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exit(1);
}
