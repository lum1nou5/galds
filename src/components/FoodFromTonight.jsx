import { useEffect, useMemo, useRef, useState } from "react";
import { tonightFits, atHomeDinners, DEFAULT_EMERGENCY } from "../lib/bridge.js";
import { addDays, mondayOf, fmtWeekday, fmtMinutes, todayIso } from "../lib/week.js";
import { Collapse } from "../ui.jsx";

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
  const [more, setMore] = useState(false);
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
  const atHome = useMemo(() => (withTonight || !more ? [] : atHomeDinners(data, state, today)), [withTonight, more, data, state, today]);
  const emergency = (state.settings.emergency || DEFAULT_EMERGENCY).filter((e) => e.on !== false);
  const pickupWhen = `${fit.pickup.date === today ? "today" : "tomorrow"} from ${fmtMinutes(fit.pickup.from)}`;
  const start = async () => {
    setBusy(true);
    setError(null);
    const res = await action("/api/bridge/start", { includeTonight: withTonight, emergency: basics });
    if (!res.ok) setError(res.error);
    setBusy(false);
  };

  // Days this order would cover; not worth a Rimi order for less than two (e.g. on a Sunday).
  const firstDay = withTonight ? today : addDays(fit.pickup.date, 1);
  const daysLeft = firstDay > sunday ? 0 : Math.round((Date.parse(sunday) - Date.parse(firstDay)) / 864e5) + 1;
  if (daysLeft < 2) return null;
  const fromWord = withTonight ? "tonight" : firstDay === addDays(today, 1) ? "tomorrow" : fmtWeekday(firstDay);

  if (compact && !open)
    return (
      <button ref={ref} className="text-btn tap" onClick={() => setOpen(true)} style={{ justifySelf: "start" }}>
        Need food before {fmtWeekday(addDays(sunday, 1))}? Food from tonight
      </button>
    );

  return (
    <section ref={ref} id="tonight" className="card card-pad" style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div className="label" style={{ marginBottom: 2 }}>No groceries this week</div>
          <div style={{ fontSize: 15, fontWeight: 600 }}>Food from {fromWord} until {fmtWeekday(sunday)}</div>
          <div className="note">Pickup {pickupWhen}</div>
        </div>
        <button className="chip-btn tap hit" disabled={busy || server !== "online"} onClick={start} style={{ background: "var(--ink)", color: "var(--on-ink)", flexShrink: 0 }}>
          {busy ? "Planning…" : "Plan"}
        </button>
      </div>

      <button className="text-btn tap" aria-expanded={more} onClick={() => setMore(!more)} style={{ display: "flex", alignItems: "center", gap: 8, justifySelf: "start", color: "var(--ink-2)" }}>
        Options <span className="pm" style={{ width: 10, height: 10 }} />
      </button>
      <Collapse open={more}>
        <div style={{ display: "grid", gap: 12, paddingTop: 2 }}>
          {fit.possible && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div className="note" style={{ color: "var(--ink)" }}>
                Dinner tonight
                <br />
                <span style={{ color: "var(--ink-2)" }}>{withTonight ? `A quick one: ${fit.reason}.` : `Off: ${fit.reason}.`}</span>
              </div>
              <button className="pill sm tap hit" data-on={withTonight} aria-pressed={withTonight} onClick={() => setTonight(!withTonight)}>{withTonight ? "On" : "Off"}</button>
            </div>
          )}
          {!withTonight && atHome.length > 0 && (
            <div className="note">
              <span style={{ color: "var(--ink)" }}>Tonight from what's at home:</span> {atHome.map((d) => d.name).join(" · ")}
            </div>
          )}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <div className="note" style={{ color: "var(--ink)" }}>
              Emergency basics
              <br />
              <span style={{ color: "var(--ink-2)" }}>Only what the pantry lacks: {emergency.map((e) => e.n).join(", ")}</span>
            </div>
            <button className="pill sm tap hit" data-on={basics} aria-pressed={basics} onClick={() => setBasics(!basics)}>{basics ? "On" : "Off"}</button>
          </div>
          <div className="note">Next week's regular order stays as it is.</div>
        </div>
      </Collapse>

      {server !== "online" && <div className="note">Needs the Galds server on your Mac.</div>}
      {error && <div className="note" style={{ color: "var(--danger)" }}>{error}</div>}
      {compact && <button className="text-btn tap" onClick={() => setOpen(false)} style={{ justifySelf: "start" }}>Not now</button>}
    </section>
  );
}
