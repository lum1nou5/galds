import { DAYS } from "./constants.js";
import { addDays, rigaLocal, fmtMinutes, fmtWeekday } from "./week.js";

// Turns calendar events into per-day meal counts.
//
// Pilot (airBaltic roster, home base RIX):
//   - Sleeps away (last CHECKOUT of the day is not RIX, or a layover continues) -> no dinner.
//   - Duty ends after the dinner cutoff (default 20:00 Riga) -> no dinner.
//   - Woke up abroad -> no breakfast.
//   - Check-in / briefing before the early check-in time (default 07:00 Riga) -> commute snack instead of breakfast.
//   - Home standby counts as home.
// Partner: breakfast and dinner at home every day, except
//   - a duty ("Dežūra") by its hours: a day shift (08:00–20:00) -> no dinner; a night or 24 h duty -> no dinner
//     that day and no breakfast the next morning;
//   - any other timed event covering the breakfast (06:45–07:30) or dinner (18:30–19:30) window.

const HOME = "RIX";
const BREAKFAST_WINDOW = [6 * 60 + 45, 7 * 60 + 30];
const DINNER_WINDOW = [18 * 60 + 30, 19 * 60 + 30];
// A duty that starts by 21:00 means leaving before dinner (a 20:00 night duty), so duties use a longer window.
const DUTY_DINNER_WINDOW = [18 * 60 + 30, 21 * 60];
const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// Accepts the Google Calendar connector's response ({ events: [...] }), a bare array,
// or compact { summary, start, end, location } objects with ISO strings.
export function normalizeEvents(input) {
  const list = Array.isArray(input) ? input : Array.isArray(input?.events) ? input.events : [];
  return list
    .filter((e) => e && e.status !== "cancelled")
    .map((e) => {
      const s = typeof e.start === "string" ? { dateTime: e.start } : e.start || {};
      const en = typeof e.end === "string" ? { dateTime: e.end } : e.end || {};
      const allDay = !s.dateTime;
      return {
        summary: String(e.summary || "").trim(),
        location: String(e.location || ""),
        description: String(e.description || ""),
        allDay,
        start: allDay ? null : Date.parse(s.dateTime),
        end: allDay ? null : Date.parse(en.dateTime || s.dateTime),
        startDate: allDay ? String(s.date || "").slice(0, 10) : null,
      };
    })
    .filter((e) => e.allDay || Number.isFinite(e.start))
    .sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
}

const route = (e) => e.location.split(" (")[0].trim();
const kind = (e) => {
  const s = e.summary.toUpperCase();
  if (s.includes("SBYHOME")) return "standby-home";
  if (s.includes("DEBRIEFING")) return "debriefing";
  if (s.includes("BRIEFING")) return "briefing";
  if (s.includes("CHECKIN")) return "checkin";
  if (s.includes("CHECKOUT")) return "checkout";
  if (/[A-Z]{3}-[A-Z]{3}/.test(route(e))) return "flight";
  return "other";
};

// Per Riga date: duty start/end, overnight location and the day's route.
function pilotDays(events) {
  const byDate = {};
  events.filter((e) => !e.allDay).forEach((e) => {
    const { date } = rigaLocal(e.start);
    (byDate[date] = byDate[date] || []).push(e);
  });
  const dates = Object.keys(byDate).sort();
  const out = {};
  let sleep = HOME;
  // Walk forward from the first date with events so layovers carry over.
  if (dates.length) {
    for (let d = dates[0]; d <= dates[dates.length - 1]; d = addDays(d, 1)) {
      const evs = byDate[d] || [];
      const woke = sleep;
      const starts = evs.filter((e) => ["checkin", "briefing"].includes(kind(e)));
      const duty = evs.filter((e) => kind(e) !== "other" && kind(e) !== "standby-home");
      const checkouts = evs.filter((e) => kind(e) === "checkout");
      if (checkouts.length) sleep = route(checkouts[checkouts.length - 1]).slice(0, 3) || sleep;
      const legs = evs.filter((e) => kind(e) === "flight").map(route);
      out[d] = {
        woke,
        sleep,
        standby: evs.some((e) => kind(e) === "standby-home"),
        sim: evs.some((e) => /\bFFS|\bSIM\b/i.test(e.summary)),
        firstStart: starts.length ? rigaLocal(starts[0].start).minutes : null,
        dutyEnd: duty.length ? rigaLocal(Math.max(...duty.map((e) => e.end))).minutes : null,
        dutyEndsNextDay: duty.some((e) => rigaLocal(e.end).date > d),
        legs,
      };
    }
  }
  return { out, lastSleep: sleep, lastDate: dates[dates.length - 1] };
}

const legsLabel = (legs) => {
  if (!legs.length) return "";
  const stops = [legs[0].split("-")[0]];
  legs.forEach((l) => stops.push(l.split("-")[1]));
  return stops.join("–");
};

export function cfgFromCalendars({ weekOf, pilot = [], partner = [], settings = {} }) {
  const cutoff = toMin(settings.dinnerCutoff || "20:00");
  const early = toMin(settings.earlyCheckin || "07:00");
  const others = Math.max(0, (settings.household || 2) - 2);
  const p = pilotDays(normalizeEvents(pilot));
  const partnerEvents = normalizeEvents(partner).filter((e) => !e.allDay);

  const cfg = {};
  DAYS.forEach((day, i) => {
    const date = addDays(weekOf, i);
    const notes = [];

    // --- pilot ---
    let info = p.out[date];
    if (!info) {
      // No events that day: at whatever base the last known day ended (home unless still on a layover).
      const sleep = p.lastDate && date > p.lastDate ? p.lastSleep : HOME;
      info = { woke: sleep, sleep, firstStart: null, dutyEnd: null, legs: [], standby: false };
    }
    const meHomeAtNight = info.sleep === HOME && !info.dutyEndsNextDay;
    const meDinner = meHomeAtNight && (info.dutyEnd === null || info.dutyEnd <= cutoff) ? 1 : 0;
    const wokeHome = info.woke === HOME;
    const earlyStart = info.firstStart !== null && info.firstStart < early;
    const meBreakfast = wokeHome && !earlyStart ? 1 : 0;
    const meSnack = wokeHome && earlyStart ? 1 : 0;

    if (info.legs.length) notes.push(`✈ ${legsLabel(info.legs)}`);
    else if (info.standby) notes.push("Home standby");
    else if (info.sim) notes.push("Simulator");
    else if (info.firstStart !== null) notes.push("Ground duty");
    if (earlyStart && wokeHome) notes.push(`check-in ${fmtMinutes(info.firstStart)}`);
    if (!wokeHome && !info.legs.length) notes.push(`Away (${info.woke})`);
    if (info.sleep !== HOME) notes.push(`night in ${info.sleep}`);
    else if (info.dutyEnd !== null && info.dutyEnd > cutoff) notes.push(`home ${fmtMinutes(info.dutyEnd)}`);

    // --- partner ---
    let herBreakfast = 1;
    let herDinner = 1;
    const overlaps = (e, [a, b], onDate) => {
      const s = rigaLocal(e.start);
      const en = rigaLocal(e.end);
      const from = s.date < onDate ? -1 : s.date === onDate ? s.minutes : Infinity;
      const to = en.date > onDate ? 24 * 60 + 1 : en.date === onDate ? en.minutes : -Infinity;
      return from < b && to > a;
    };
    partnerEvents.forEach((e) => {
      const startDate = rigaLocal(e.start).date;
      // A duty ("Dežūra") counts by its own hours like anything else: 08:00–20:00 misses dinner only,
      // 20:00–08:00 (or 24 h) misses dinner and the next breakfast.
      if (/de[žz]ūr|de[žz]ur/i.test(e.summary)) {
        const overnight = rigaLocal(e.end).date > startDate;
        if (startDate === date && overlaps(e, DUTY_DINNER_WINDOW, date) && herDinner) {
          herDinner = 0;
          notes.push(overnight ? "Partner: night duty" : `Partner: on duty until ${fmtMinutes(rigaLocal(e.end).minutes)}`);
        }
        if (overlaps(e, BREAKFAST_WINDOW, date)) herBreakfast = 0;
        return;
      }
      if (overlaps(e, DINNER_WINDOW, date) && herDinner) {
        herDinner = 0;
        notes.push(`Partner: ${e.summary}`);
      }
      if (overlaps(e, BREAKFAST_WINDOW, date)) herBreakfast = 0;
    });

    cfg[day] = {
      dinner: meDinner + herDinner + others,
      breakfast: meBreakfast + herBreakfast + others,
      snack: meSnack,
      note: notes.join(" · "),
      away: info.sleep !== HOME, // the pilot sleeps away (layover) that night
    };
  });
  return cfg;
}

// Duty-looking events in the personal calendar (e.g. "RIX prep · Report: RIX CHECKIN 11:45") on days the airBaltic
// roster shows nothing: the roster may be stale or the duty cancelled. One line per day, for the app to show.
const DUTY_HINT = /\b(check-?in|report:|briefing)\b/i;
export function rosterMismatches({ pilot = [], personal = [], from, to }) {
  const duty = new Set(normalizeEvents(pilot).filter((e) => !e.allDay).map((e) => rigaLocal(e.start).date));
  const days = new Map();
  normalizeEvents(personal)
    .filter((e) => !e.allDay && DUTY_HINT.test(`${e.summary} ${e.description}`))
    .forEach((e) => {
      const d = rigaLocal(e.start).date;
      if (d >= from && d <= to && !duty.has(d) && !days.has(d)) days.set(d, e.summary);
    });
  return [...days].map(([d, s]) => `Your personal calendar has "${s}" on ${fmtWeekday(d)}, but the airBaltic roster shows no duty that day.`);
}
