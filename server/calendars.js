import fs from "node:fs";
import path from "node:path";
import { STATE_DIR, updateState } from "./store.js";
import { fetchIcs, parseIcs } from "./ics.js";
import { syncCalendar } from "./core.js";
import { cfgFromCalendars } from "../src/lib/roster.js";
import { addDays, defaultWeekOf } from "../src/lib/week.js";

// Calendar links (iCal addresses) so Galds can read the calendars itself, any day, without the Sunday Cowork
// task: the airBaltic roster download link, the partner's calendar and the personal calendar (pickup slot only).
// They are private addresses, so they stay on the Mac in state/calendars.json (never synced to the phones).
const FILE = path.join(STATE_DIR, "calendars.json");
export const CAL_KINDS = ["pilot", "partner", "personal"];

export function readCalendars() {
  try {
    const c = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return Object.fromEntries(CAL_KINDS.map((k) => [k, typeof c[k] === "string" ? c[k] : ""]));
  } catch {
    return { pilot: "", partner: "", personal: "" };
  }
}

// Which links are set, without revealing them.
export const calendarStatus = () => {
  const c = readCalendars();
  return Object.fromEntries(CAL_KINDS.map((k) => [k, !!c[k]]));
};

// patch: { pilot?, partner?, personal? }; "" removes a link.
export function saveCalendars(patch = {}) {
  const next = readCalendars();
  for (const k of CAL_KINDS) {
    if (typeof patch[k] !== "string") continue;
    const v = patch[k].trim();
    if (v && !/^(https|webcal):\/\/\S+$/i.test(v)) throw new Error(`The ${k} link must start with https:// or webcal://`);
    next[k] = v;
  }
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(next, null, 2));
  fs.chmodSync(FILE, 0o600);
  return calendarStatus();
}

// The events the scheduled calendar task (Google Calendar connector) saved in state/<kind>.json, if under 36 h old.
const SAVED_MAX_AGE_MS = 36 * 3600e3;
function savedCalendar(kind) {
  const file = path.join(STATE_DIR, `${kind}.json`);
  try {
    if (Date.now() - fs.statSync(file).mtimeMs > SAVED_MAX_AGE_MS) return null;
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(json) ? json : Array.isArray(json?.events) ? json.events : null;
  } catch {
    return null;
  }
}

// Reads every linked calendar for the days around a week (from four days before, for trips that started earlier).
// Also keeps a copy in state/<kind>.json, like the Cowork task does.
export async function fetchWeek(weekOf) {
  const links = readCalendars();
  const fromMs = Date.parse(`${addDays(weekOf, -4)}T00:00:00Z`) - 3 * 3600e3;
  const toMs = Date.parse(`${addDays(weekOf, 7)}T00:00:00Z`);
  const events = {};
  const errors = [];
  await Promise.all(
    CAL_KINDS.map(async (k) => {
      if (!links[k]) {
        // No link: use the copy the scheduled calendar task saved, if it's recent.
        const saved = savedCalendar(k);
        if (saved) events[k] = saved;
        return;
      }
      try {
        events[k] = parseIcs(await fetchIcs(links[k]), { fromMs, toMs });
        fs.writeFileSync(path.join(STATE_DIR, `${k}.json`), JSON.stringify({ events: events[k] }, null, 1));
      } catch (e) {
        errors.push(`${k === "pilot" ? "Roster" : k === "partner" ? "Partner's calendar" : "Personal calendar"}: ${e.message}`);
      }
    })
  );
  return { events, errors, linked: CAL_KINDS.filter((k) => links[k]) };
}

// "Sync now": read the calendars and plan (or re-plan) the regular week.
export async function syncFromLinks(weekOf = defaultWeekOf()) {
  const { events, errors, linked } = await fetchWeek(weekOf);
  if (!linked.includes("pilot") && !linked.includes("partner")) throw new Error("Add your calendar links in Settings first.");
  if (!events.pilot && !events.partner) throw new Error(`Couldn't read the calendars. ${errors.join(" ")}`);
  return updateState((s, data) => ({
    ...syncCalendar(s, data, { pilot: events.pilot || [], partner: events.partner || [], personal: events.personal || [], weekOf }),
    calendarErrors: errors,
  }));
}

// This week's meals from the calendars, for a "food from tonight" order; null when no links are set or they fail.
export async function thisWeekCfg(monday, settings) {
  const { events } = await fetchWeek(monday);
  if (!events.pilot && !events.partner) return null;
  return cfgFromCalendars({ weekOf: monday, pilot: events.pilot || [], partner: events.partner || [], settings });
}
