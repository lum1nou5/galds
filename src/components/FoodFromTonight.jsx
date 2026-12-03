import { useEffect, useMemo, useRef, useState } from "react";
import { tonightFits, atHomeDinners, DEFAULT_EMERGENCY } from "../lib/bridge.js";
import { addDays, mondayOf, fmtWeekday, fmtMinutes, todayIso } from "../lib/week.js";
import { Icon } from "../ui.jsx";

// "Food from tonight": when nothing was ordered for this week (a missed Sunday), plan the days left until Sunday
// and pick up as soon as Rimi allows. Shown at the top when today isn't covered; a small link otherwise.
export default function FoodFromTonight({ state, data, action, server, compact = false }) {
  const today = todayIso();
  const sunday = addDays(mondayOf(today), 6);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);
  const fit = useMemo(() => tonightFits(now, state.settings), [now, state.settings]);
  const [tonight, setTonight] = useState(null); // null = follow the suggestion
  const [basics, setBasics] = useState(true);
  const [open, setOpen] = useState(!compact);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (window.location.hash === "#tonight" && ref.current) {
      setOpen(true);
      ref.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);
  const withTonight = fit.possible && (tonight ?? fit.fits);
  const atHome = useMemo(() => (withTonight ? [] : atHomeDinners(data, state, today)), [withTonight, data, state, today]);
  const emergency = (state.settings.emergency || DEFAULT_EMERGENCY).filter((e) => e.on !== false);
  const pickupWhen = `${fit.pickup.date === today ? "today" : "tomorrow"} from ${fmtMinutes(fit.pickup.from)}`;
  const start = async () => {
    setBusy(true);
    setError(null);
    const res = await action("/api/bridge/start", { includeTonight: withTonight, emergency: basics });
    if (!res.ok) setError(res.error);
    setBusy(false);
  };

  if (compact && !open)
    return (
      <button ref={ref} className="text-btn tap" onClick={() => setOpen(true)} style={{ justifySelf: "start" }}>
        Need food before {fmtWeekday(addDays(sunday, 1))}? Food from tonight
      </button>
    );

  return (
    <section ref={ref} id="tonight" className="card card-pad" style={{ display: "grid", gap: 12, marginBottom: 18 }}>
      <div>
        <div className="label" style={{ marginBottom: 4 }}>{compact ? "Food from tonight" : "No groceries for this week"}</div>
        <div className="h-sub">Food from {withTonight ? "tonight" : fit.pickup.date === today ? "tomorrow" : fmtWeekday(addDays(fit.pickup.date, 1))} until {fmtWeekday(sunday)}</div>
        <div className="note" style={{ marginTop: 4 }}>
          Plans the days left this week from your calendars and suggests the earliest Rimi pickup: <b style={{ color: "var(--ink)" }}>{pickupWhen}</b>. Next week's regular order stays as it is.
        </div>
      </div>

      {fit.possible && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div className="note" style={{ color: "var(--ink)" }}>
            Dinner tonight
            <br />
            <span style={{ color: "var(--ink-2)" }}>{withTonight ? `A quick one (under 30 min): ${fit.reason}.` : `Off: ${fit.reason}.`}</span>
          </div>
          <button className="pill sm tap hit" data-on={withTonight} aria-pressed={withTonight} onClick={() => setTonight(!withTonight)}>{withTonight ? "On" : "Off"}</button>
        </div>
      )}

      {!withTonight && atHome.length > 0 && (
        <div>
          <div className="note" style={{ marginBottom: 6, color: "var(--ink)" }}>Tonight from what's at home</div>
          <div className="rows">
            {atHome.map((d) => (
              <div key={d.id} style={{ padding: "8px 0" }}>
                <div style={{ fontSize: 15 }}>{d.name} <span className="note">· {d.time} min</span></div>
                <div className="note">{d.missing.length ? `Check you have: ${d.missing.join(", ")}` : "Everything should be at home"}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div className="note" style={{ color: "var(--ink)" }}>
          Emergency basics
          <br />
          <span style={{ color: "var(--ink-2)" }}>{emergency.map((e) => e.n).join(", ")} (only what the pantry lacks)</span>
        </div>
        <button className="pill sm tap hit" data-on={basics} aria-pressed={basics} onClick={() => setBasics(!basics)}>{basics ? "On" : "Off"}</button>
      </div>

      <button className="btn tap" disabled={busy || server !== "online"} onClick={start}>
        {busy ? "Planning…" : <><Icon name="clock" size={16} /> Plan food from {withTonight ? "tonight" : "tomorrow"}</>}
      </button>
      {server !== "online" && <div className="note">Needs the Galds server on your Mac.</div>}
      {error && <div className="note" style={{ color: "var(--danger)" }}>{error}</div>}
      {compact && <button className="text-btn tap" onClick={() => setOpen(false)} style={{ justifySelf: "start" }}>Not now</button>}
    </section>
  );
}
