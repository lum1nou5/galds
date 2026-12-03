// Minimal iCalendar (RFC 5545) reader for calendar links: the airBaltic roster download link and Google
// Calendar's "Secret address in iCal format". Returns events in the Google Calendar connector's shape
// ({ summary, location, description, status, start: { dateTime } | { date }, end }), which the roster code reads.
// Handles TZID/UTC/floating times, all-day events, DURATION, simple RRULEs (DAILY/WEEKLY/MONTHLY/YEARLY with
// INTERVAL, COUNT, UNTIL, weekly BYDAY), EXDATE and moved occurrences (RECURRENCE-ID).

const DEFAULT_TZ = "Europe/Riga";
const DAY_MS = 864e5;

const unfold = (text) => String(text).replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
const unescape = (v) => v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

function parseLine(line) {
  const i = line.indexOf(":");
  if (i < 0) return null;
  const [name, ...rawParams] = line.slice(0, i).split(";");
  const params = Object.fromEntries(rawParams.map((p) => p.split("=")).map(([k, v]) => [k.toUpperCase(), (v || "").replace(/^"|"$/g, "")]));
  return { name: name.toUpperCase(), params, value: line.slice(i + 1) };
}

const validTz = (tz) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

// Offset of a time zone at an instant, in ms.
function tzOffset(ms, tz) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(ms))
      .map((x) => [x.type, x.value])
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms;
}

// Wall-clock time in a zone -> epoch ms.
function zoned(y, mo, d, h, mi, s, tz) {
  const wall = Date.UTC(y, mo, d, h, mi, s);
  let guess = wall;
  for (let k = 0; k < 3; k++) guess = wall - tzOffset(guess, tz);
  return guess;
}

// A DTSTART/DTEND/EXDATE value -> { allDay, date } | { allDay: false, ms, wall: [y,mo,d,h,mi,s], tz }.
function parseTime(value, params = {}) {
  const v = value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (params.VALUE === "DATE" || h === undefined) return { allDay: true, date: `${y}-${mo}-${d}` };
  const wall = [+y, +mo - 1, +d, +h, +mi, +(s || 0)];
  if (z) return { allDay: false, ms: Date.UTC(...wall), wall, tz: "UTC" };
  const tz = params.TZID && validTz(params.TZID) ? params.TZID : DEFAULT_TZ;
  return { allDay: false, ms: zoned(...wall, tz), wall, tz };
}

function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec((v || "").trim());
  if (!m) return null;
  const [, sign, w, d, h, mi, s] = m;
  const ms = (((+w || 0) * 7 + (+d || 0)) * 24 * 3600 + (+h || 0) * 3600 + (+mi || 0) * 60 + (+s || 0)) * 1000;
  return sign === "-" ? -ms : ms;
}

const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDaysIso = (iso, n) => isoDate(Date.parse(`${iso}T12:00:00Z`) + n * DAY_MS);
const BYDAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

// Occurrence starts of a recurring event, as wall-clock arrays (or ISO dates for all-day), up to `toMs`.
function* occurrences(start, rule, toMs) {
  const r = Object.fromEntries(rule.split(";").map((p) => p.split("=")));
  const freq = r.FREQ;
  const interval = Math.max(1, +r.INTERVAL || 1);
  const count = r.COUNT ? +r.COUNT : Infinity;
  const until = r.UNTIL ? parseTime(r.UNTIL, {}) : null;
  const untilMs = until ? (until.allDay ? Date.parse(`${until.date}T23:59:59Z`) : until.ms) : Infinity;
  const days = r.BYDAY ? r.BYDAY.split(",").map((x) => BYDAY[x.slice(-2)]).filter((x) => x !== undefined) : null;
  const base = start.allDay ? Date.parse(`${start.date}T12:00:00Z`) : Date.UTC(start.wall[0], start.wall[1], start.wall[2], 12);
  const toInstant = (dayMs) => {
    const d = new Date(dayMs);
    if (start.allDay) return { allDay: true, date: isoDate(dayMs), ms: Date.parse(`${isoDate(dayMs)}T00:00:00Z`) };
    const wall = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), start.wall[3], start.wall[4], start.wall[5]];
    return { allDay: false, wall, tz: start.tz, ms: start.tz === "UTC" ? Date.UTC(...wall) : zoned(...wall, start.tz) };
  };
  let n = 0;
  for (let k = 0; k < 2000 && n < count; k++) {
    let candidates = [];
    if (freq === "DAILY") candidates = [base + k * interval * DAY_MS];
    else if (freq === "WEEKLY") {
      const weekStart = base + k * interval * 7 * DAY_MS;
      const dow0 = new Date(base).getUTCDay();
      candidates = (days || [dow0]).map((dw) => weekStart + ((dw - dow0 + 7) % 7) * DAY_MS).sort((a, b) => a - b);
    } else if (freq === "MONTHLY") {
      const d = new Date(base);
      const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k * interval, d.getUTCDate(), 12);
      if (new Date(t).getUTCDate() === d.getUTCDate()) candidates = [t];
    } else if (freq === "YEARLY") {
      const d = new Date(base);
      const t = Date.UTC(d.getUTCFullYear() + k * interval, d.getUTCMonth(), d.getUTCDate(), 12);
      if (new Date(t).getUTCDate() === d.getUTCDate()) candidates = [t];
    } else return;
    for (const c of candidates) {
      if (c < base) continue;
      const occ = toInstant(c);
      if (occ.ms > untilMs || occ.ms > toMs || n >= count) return;
      n++;
      yield occ;
    }
  }
}

const toOut = (t, endMs, endDate) =>
  t.allDay ? { start: { date: t.date }, end: { date: endDate } } : { start: { dateTime: new Date(t.ms).toISOString() }, end: { dateTime: new Date(endMs).toISOString() } };

// Events overlapping [fromMs, toMs].
export function parseIcs(text, { fromMs = -Infinity, toMs = Infinity } = {}) {
  const lines = unfold(text).split("\n");
  const raw = [];
  let cur = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") cur = { props: {}, exdates: [] };
    else if (line === "END:VEVENT") {
      if (cur) raw.push(cur);
      cur = null;
    } else if (cur) {
      const p = parseLine(line);
      if (!p) continue;
      if (p.name === "EXDATE") p.value.split(",").forEach((v) => cur.exdates.push(parseTime(v, p.params)));
      else if (!cur.props[p.name]) cur.props[p.name] = p;
    }
  }
  const moved = new Set(raw.filter((e) => e.props["RECURRENCE-ID"]).map((e) => `${e.props.UID?.value}|${parseTime(e.props["RECURRENCE-ID"].value, e.props["RECURRENCE-ID"].params)?.ms ?? parseTime(e.props["RECURRENCE-ID"].value, e.props["RECURRENCE-ID"].params)?.date}`));
  const out = [];
  for (const e of raw) {
    const P = e.props;
    const start = P.DTSTART && parseTime(P.DTSTART.value, P.DTSTART.params);
    if (!start) continue;
    const endT = P.DTEND && parseTime(P.DTEND.value, P.DTEND.params);
    const dur = P.DURATION ? parseDuration(P.DURATION.value) : null;
    const startMs = start.allDay ? Date.parse(`${start.date}T00:00:00Z`) : start.ms;
    const length = endT ? (endT.allDay ? Date.parse(`${endT.date}T00:00:00Z`) : endT.ms) - startMs : dur ?? (start.allDay ? DAY_MS : 0);
    const base = {
      summary: P.SUMMARY ? unescape(P.SUMMARY.value) : "",
      location: P.LOCATION ? unescape(P.LOCATION.value) : "",
      description: P.DESCRIPTION ? unescape(P.DESCRIPTION.value) : "",
      status: (P.STATUS?.value || "CONFIRMED").toLowerCase(),
    };
    const exd = new Set(e.exdates.filter(Boolean).map((x) => (x.allDay ? x.date : x.ms)));
    const uid = P.UID?.value;
    const emit = (t) => {
      const sMs = t.allDay ? Date.parse(`${t.date}T00:00:00Z`) : t.ms;
      const eMs = sMs + length;
      if (eMs < fromMs || sMs > toMs) return;
      out.push({ ...base, ...toOut(t, eMs, t.allDay ? addDaysIso(t.date, Math.max(1, Math.round(length / DAY_MS))) : null) });
    };
    if (P.RRULE && !P["RECURRENCE-ID"]) {
      for (const occ of occurrences(start, P.RRULE.value, toMs)) {
        const key = occ.allDay ? occ.date : occ.ms;
        if (exd.has(key) || moved.has(`${uid}|${key}`)) continue;
        emit(occ);
      }
    } else emit(start);
  }
  return out.sort((a, b) => Date.parse(a.start.dateTime || a.start.date) - Date.parse(b.start.dateTime || b.start.date));
}

// Downloads a calendar link (webcal:// is read as https://).
export async function fetchIcs(url, { timeoutMs = 20000 } = {}) {
  const href = String(url).trim().replace(/^webcal:\/\//i, "https://");
  if (!/^https:\/\//i.test(href)) throw new Error("calendar links must start with https:// or webcal://");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(href, { signal: ctl.signal, headers: { accept: "text/calendar, */*" } });
    if (!res.ok) throw new Error(`the link answered ${res.status}`);
    const text = await res.text();
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("the link didn't return a calendar");
    return text;
  } catch (e) {
    throw new Error(e.name === "AbortError" ? "the link timed out" : e.message);
  } finally {
    clearTimeout(timer);
  }
}
