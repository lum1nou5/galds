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
import fs from "node:fs";
import path from "node:path";
import { readState, updateState } from "../server/store.js";
import { syncCalendar, startFilling, applyResult, failOrder, markBooked, markInCalendar, calendarTodo } from "../server/core.js";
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
const out = (x) => console.log(typeof x === "string" ? x : JSON.stringify(x, null, 2));

function summary(state) {
  const days = DAYS.map((d) => {
    const c = state.cfg[d];
    const meals = [c.breakfast && `B${c.breakfast}`, c.snack && `S${c.snack}`, c.dinner && `D${c.dinner}`].filter(Boolean).join(" ") || "—";
    return `${d} ${fmtDay(dayDate(state.weekOf, d))}: ${meals}${c.note ? `  (${c.note})` : ""}`;
  });
  return {
    weekOf: state.weekOf,
    order: state.order.status,
    orderWeekOf: state.order.weekOf,
    hasPlan: !!state.plan,
    pickup: state.pickup,
    booked: state.booked,
    calendarTodo: calendarTodo(state.booked),
    days,
  };
}

try {
  if (cmd === "status") {
    const s = readState();
    out({ ...summary(s), approvedAt: s.order.approvedAt, fillingAt: s.order.fillingAt, error: s.order.error, result: s.order.result });
  } else if (cmd === "week") {
    // Fetch from four days early so a trip or night duty that started before Monday is known.
    const weekOf = flag("week") || defaultWeekOf();
    out({ weekOf, pickupDate: addDays(weekOf, -1), fetchFrom: `${addDays(weekOf, -4)}T00:00:00`, fetchTo: `${addDays(weekOf, 7)}T00:00:00` });
  } else if (cmd === "calendar") {
    const s = updateState((st, data) => syncCalendar(st, data, { pilot: readJson(flag("pilot")), partner: readJson(flag("partner")), personal: readJson(flag("personal")), weekOf: flag("week") }));
    out(summary(s));
  } else if (cmd === "export") {
    const dir = args[0];
    if (!dir) throw new Error("Usage: export <dir>");
    const s = readState();
    if (!["approved", "filling"].includes(s.order.status)) throw new Error(`Order is "${s.order.status}", nothing approved to export`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "rimi-list.txt"), s.order.text);
    fs.writeFileSync(path.join(dir, "rimi-list.json"), JSON.stringify(s.order.json, null, 2));
    out({ wrote: [path.join(dir, "rimi-list.txt"), path.join(dir, "rimi-list.json")], items: s.order.json.items.length });
  } else if (cmd === "filling") {
    out({ order: updateState((s) => startFilling(s)).order.status });
  } else if (cmd === "result") {
    const s = updateState((st, data) => applyResult(st, data, readJson(args[0])));
    out({ order: s.order.status, result: s.order.result });
    const r = s.order.result || {};
    const total = typeof r.cartTotal === "number" ? ` — ${r.cartTotal.toFixed(2).replace(".", ",")} €` : "";
    const code = r.discountCode ? ` Code ${r.discountCode}${r.discount ? ` saved ${r.discount.toFixed(2).replace(".", ",")} €` : ""}.` : "";
    const missing = r.notFound?.length ? ` ${r.notFound.length} item${r.notFound.length > 1 ? "s" : ""} missing.` : "";
    await notify(`Rimi cart ready${total}.${code}${missing} ${r.suggestedSlot ? `Suggested pickup ${r.suggestedSlot} — book it and pay in Rimi.` : "Choose a pickup slot and pay in Rimi."}`);
  } else if (cmd === "fail") {
    out({ order: updateState((s) => failOrder(s, args.join(" ") || "Unknown error")).order.status });
    await notify(`Couldn't fill the Rimi cart — ${args.join(" ") || "unknown error"}`);
  } else if (cmd === "booked") {
    const s = updateState((st) =>
      markBooked(st, { date: flag("date"), from: flag("from"), to: flag("to"), total: flag("total"), orderNo: flag("order"), place: flag("place"), source: flag("source") || "rimi" })
    );
    out({ order: s.order.status, booked: s.booked, calendarTodo: calendarTodo(s.booked) });
  } else if (cmd === "in-calendar") {
    out({ booked: updateState((s) => markInCalendar(s, args[0])).booked });
  } else {
    out("Commands: status | week | calendar --pilot f --partner f [--week YYYY-MM-DD] | export <dir> | filling | result <file> | fail <msg> | booked --from HH:MM --to HH:MM [--date] [--total] [--order] [--place] | in-calendar <eventId>");
    process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exit(1);
}
