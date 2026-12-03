import { readState, updateState } from "./store.js";
import { sendPush } from "./push.js";
import { coversToday } from "../src/lib/bridge.js";
import { orderActive } from "../src/lib/snapshot.js";
import { defaultWeekOf, fmtDay, addDays, mondayOf, rigaLocal } from "../src/lib/week.js";

// Reminders for a missed Sunday: pushed to the phones once each, between 08:00 and 21:00 Riga time.
//   bridge:<monday>  nothing ordered for this week yet -> "Food from tonight"
//   plan:<weekOf>    the next regular week isn't planned (the Sunday task didn't run) -> Sync now
//   send:<weekOf>    it's planned but not sent by Thursday evening -> send it for Sunday's pickup
export function nudgeFor(state, now = new Date()) {
  const { date: today, minutes } = rigaLocal(now);
  if (minutes < 8 * 60 || minutes >= 21 * 60) return null;
  const done = state.nudged || {};
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay(); // Sun = 0
  const monday = mondayOf(today);
  const list = [];
  if (!coversToday(state, today) && !state.bridge)
    list.push({ key: `bridge:${monday}`, body: "No groceries ordered for this week. Open Galds → Food from tonight; pickup can still be today." });
  const next = defaultWeekOf(now);
  const week = `${fmtDay(next)}–${fmtDay(addDays(next, 6))}`;
  const planned = state.weekOf === next && !!state.plan;
  if (!planned && (dow !== 0 || minutes >= 12 * 60)) list.push({ key: `plan:${next}`, body: `Nothing planned yet for ${week}. Open Galds → Sync now to plan it.` });
  if (planned && !orderActive(state) && ((dow === 4 && minutes >= 18 * 60) || dow === 5 || dow === 6))
    list.push({ key: `send:${next}`, body: `The plan for ${week} is ready but not sent. Send it by Saturday for Sunday's pickup.` });
  return list.find((n) => !done[n.key]) || null;
}

export async function checkNudges(now = new Date()) {
  const n = nudgeFor(readState(), now);
  if (!n) return null;
  await sendPush({ title: "Galds", body: n.body, url: n.key.startsWith("bridge") ? "/#tonight" : "/", tag: n.key });
  updateState((s) => ({ ...s, nudged: { ...s.nudged, [n.key]: new Date(now).toISOString() } }));
  return n;
}

export function startNudges(everyMs = 10 * 60 * 1000) {
  const run = () => checkNudges().catch((e) => console.error("nudge:", e.message));
  setTimeout(run, 60 * 1000);
  return setInterval(run, everyMs);
}
