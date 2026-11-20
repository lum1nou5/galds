import { DAYS, TZ } from "./constants.js";

// Calendar dates are plain "YYYY-MM-DD" strings in Riga time; arithmetic is done at UTC noon to dodge DST.
const toDate = (iso) => new Date(`${iso}T12:00:00Z`);
const toIso = (date) => date.toISOString().slice(0, 10);

export const addDays = (iso, n) => {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
};

// Today's date in Riga.
export const todayIso = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export const mondayOf = (iso) => {
  const dow = (toDate(iso).getUTCDay() + 6) % 7; // Mon = 0
  return addDays(iso, -dow);
};

// Orders are prepared one week ahead: the next order is picked up on the coming Sunday
// (a week from today when today is Sunday) and covers the Mon–Sun right after it.
export const nextPickupSunday = (now = new Date()) => {
  const today = todayIso(now);
  const dow = toDate(today).getUTCDay(); // Sun = 0
  return addDays(today, dow === 0 ? 7 : 7 - dow);
};

export const defaultWeekOf = (now = new Date()) => addDays(nextPickupSunday(now), 1);

export const dayDate = (weekOf, day) => addDays(weekOf, DAYS.indexOf(day));

export const fmtDay = (iso) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(toDate(iso));

// Riga local {date, minutes} for an instant.
export const rigaLocal = (instant) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(instant)).map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
};

export const fmtMinutes = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// "Sun 25 Oct"
export const fmtWeekday = (iso) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(toDate(iso)).replace(",", "");
