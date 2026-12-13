import { normalizeEvents } from "./roster.js";
import { addDays, rigaLocal, fmtMinutes, fmtDay, todayIso } from "./week.js";

// Chooses the suggested Rimi Drive pickup window for a Sunday from the pilot's own calendars
// (airBaltic roster + personal calendar).
//   - Never before settings.pickupEarliest (12:00); preferably within pickupFrom–pickupTo (14:00–18:00).
//   - After a night duty on Saturday (any duty between 22:00 Saturday and 05:00 Sunday), or when he
//     sleeps away from Riga on Saturday night, the slot is left to him ("manual").
//   - Otherwise: the first hour in the preferred window with 30 min clear of every timed event;
//     if the preferred window is full, the first such hour from pickupEarliest.
// All-day events (reminders, anniversaries) don't block a slot.

const HOME = "RIX";
const BUFFER = 30;
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// [from, to] minutes of an event on a Riga date, or null if it doesn't touch that date.
function onDate(e, date) {
  const s = rigaLocal(e.start);
  const en = rigaLocal(e.end);
  if (s.date > date || en.date < date) return null;
  return [s.date < date ? 0 : s.minutes, en.date > date ? 24 * 60 : en.minutes];
}

const overlaps = ([a, b], [c, d]) => a < d && c < b;
const isRosterDuty = (e) => !/SBYHOME/i.test(e.summary);
const isCheckout = (e) => /CHECKOUT/i.test(e.summary);

export function pickupWindow({ date, pilot = [], personal = [], settings = {} }) {
  const earliest = toMin(settings.pickupEarliest || "12:00");
  const from = Math.max(earliest, toMin(settings.pickupFrom || "14:00"));
  const to = toMin(settings.pickupTo || "18:00");
  const saturday = addDays(date, -1);
  const roster = normalizeEvents(pilot).filter((e) => !e.allDay);
  const own = normalizeEvents(personal).filter((e) => !e.allDay);
  const base = { date, label: `Sun ${fmtDay(date)}` };

  const nightDuty = roster.some((e) => {
    if (!isRosterDuty(e)) return false;
    const sat = onDate(e, saturday);
    const sun = onDate(e, date);
    return (sat && overlaps(sat, [22 * 60, 24 * 60])) || (sun && overlaps(sun, [0, 5 * 60]));
  });
  if (nightDuty) return { ...base, status: "manual", reason: "night duty on Saturday" };

  // Where he is on Sunday afternoon: the base of the last check-out before the end of the window.
  const before = (e) => {
    const en = rigaLocal(e.end);
    return en.date < date || (en.date === date && en.minutes <= to);
  };
  const lastCheckout = roster.filter((e) => isCheckout(e) && before(e)).at(-1);
  if (lastCheckout && !lastCheckout.location.trim().startsWith(HOME))
    return { ...base, status: "manual", reason: `away (${lastCheckout.location.slice(0, 3)}) on Sunday` };

  const busy = [...roster, ...own].map((e) => onDate(e, date)).filter(Boolean);
  const freeHour = (start, end) => {
    for (let t = start; t + 60 <= end; t += 30) {
      if (!busy.some((b) => overlaps(b, [t - BUFFER, t + 60 + BUFFER]))) return t;
    }
    return null;
  };
  const start = freeHour(from, to) ?? freeHour(earliest, to);
  if (start === null) return { ...base, status: "manual", reason: "calendar is full on Sunday afternoon" };
  return {
    ...base,
    status: "book",
    from: fmtMinutes(start),
    to: fmtMinutes(to),
    busy: busy.filter((b) => overlaps(b, [earliest, to])).map(([a, b]) => `${fmtMinutes(a)}–${fmtMinutes(b)}`),
  };
}

// What to say about a stored suggestion. A time that is already over is never offered.
// advice: "ok" (show from–to), "started" (the window is open but `from` has passed), "past" (don't name a time).
export function pickupAdvice(pickup, now = new Date()) {
  if (!pickup || pickup.status !== "book" || !pickup.date || !pickup.from) return pickup ? { ...pickup, advice: "ok" } : pickup;
  const today = todayIso(now);
  if (pickup.date > today) return { ...pickup, advice: "ok" };
  if (pickup.date < today) return { ...pickup, advice: "past" };
  const nowMin = rigaLocal(now).minutes;
  const from = toMin(pickup.from);
  const end = toMin(pickup.to || pickup.from);
  if (nowMin >= end) return { ...pickup, advice: "past" };
  if (nowMin > from) return { ...pickup, advice: "started" };
  return { ...pickup, advice: "ok" };
}
