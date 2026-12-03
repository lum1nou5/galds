import { useEffect, useState } from "react";
import { changeWeek } from "../lib/cooking.js";
import { DAYS } from "../lib/constants.js";
import { addDays, dayDate, fmtDay } from "../lib/week.js";
import { defaultCfg } from "../lib/state.js";
import { Collapse, Icon, Stepper } from "../ui.jsx";

const MEALS = [["breakfast", "Breakfast"], ["snack", "Snack"], ["dinner", "Dinner"]];

const syncedLabel = (iso) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Riga" }).format(new Date(iso));

function DayRow({ day, c, date, onToggle, onSet }) {
  const [open, setOpen] = useState(false);
  const active = c.dinner || c.breakfast || c.snack;
  return (
    <div>
      <div className="row" style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px" }}>
        <button className="tap" onClick={() => setOpen(!open)} aria-expanded={open} style={{ width: 50, flexShrink: 0, textAlign: "left", padding: "4px 0" }}>
          <div style={{ fontWeight: 700, fontSize: 16, letterSpacing: "-0.01em", color: active ? "var(--ink)" : "var(--ink-3)" }}>{day}</div>
          <div className="label" style={{ fontSize: 10.5, letterSpacing: "0.04em", color: "var(--ink-3)" }}>{date}</div>
        </button>
        <div className="pill-row" style={{ flex: 1, gap: 5 }}>
          {MEALS.map(([meal, label]) => (
            <button key={meal} className="pill sm tap hit" data-on={c[meal] > 0} onClick={() => onToggle(meal)} aria-pressed={c[meal] > 0}>
              {label}
              {c[meal] > 0 && <span className="count">{c[meal]}</span>}
            </button>
          ))}
        </div>
      </div>
      {c.note && (
        <div className="note" style={{ display: "flex", gap: 6, alignItems: "flex-start", padding: "0 14px 10px 74px", marginTop: -4 }}>
          {c.note.startsWith("✈") && <Icon name="plane" size={13} style={{ marginTop: 2, flexShrink: 0, transform: "rotate(90deg)" }} />}
          <span>{c.note.replace(/^✈\s*/, "")}</span>
        </div>
      )}
      <Collapse open={open}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 18px", padding: "2px 14px 14px 74px" }}>
          {MEALS.map(([meal, label]) => (
            <div key={meal} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="meta" style={{ minWidth: 66 }}>{label}</span>
              <Stepper label={label} value={c[meal]} onChange={(v) => onSet({ [meal]: v })} />
            </div>
          ))}
        </div>
      </Collapse>
    </div>
  );
}

export default function WeekCard({ state, data, update, onPlan, stale, action, server }) {
  const { cfg, filters, weekOf, settings } = state;
  const [links, setLinks] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState(null);
  useEffect(() => {
    if (server !== "online") return;
    fetch("/api/calendars").then((r) => r.json()).then((j) => setLinks(j.calendars)).catch(() => {});
  }, [server]);
  const canSync = server === "online" && (links?.pilot || links?.partner);
  const sync = async () => {
    setSyncing(true);
    setSyncError(null);
    const res = await action("/api/calendar/sync", { weekOf });
    if (!res.ok) setSyncError(res.error);
    setSyncing(false);
  };
  const warnings = [...(state.calendarErrors || []), ...(state.calendarWarnings || [])];
  const anySelected = DAYS.some((d) => cfg[d].dinner || cfg[d].breakfast || cfg[d].snack);

  const setDay = (d, patch) => update((s) => ({ ...s, cfg: { ...s.cfg, [d]: { ...s.cfg[d], ...patch } } }));
  const toggle = (d, meal) => setDay(d, { [meal]: cfg[d][meal] ? 0 : meal === "snack" ? 1 : settings.household });
  const setFilter = (patch) => update((s) => ({ ...s, filters: { ...s.filters, ...patch } }));
  // Moving on keeps the week being cooked (src/lib/cooking.js); coming back to it restores it.
  const moveWeek = (n) =>
    update((s) => {
      const w = addDays(s.weekOf, 7 * n);
      const restoring = s.cooking?.weekOf === w;
      const moved = changeWeek(s, data, w);
      return restoring ? { ...moved, calendarSyncedAt: null } : { ...moved, calendarSyncedAt: null, cfg: defaultCfg(s.settings.household) };
    });

  const filterPills = [
    ["vegOnly", "Vegetarian"],
    ["quickOnly", "Under 30 min"],
    ["lessWaste", "Less waste"],
    ["mealPrep", "Meal prep"],
  ];

  return (
    <>
      <div className="section-head">
        <span className="label">Who's home · {fmtDay(weekOf)} – {fmtDay(addDays(weekOf, 6))}</span>
        <div style={{ display: "flex", gap: 6 }}>
          <button className="chip-btn square tap hit" onClick={() => moveWeek(-1)} aria-label="Previous week"><Icon name="chevL" size={15} /></button>
          <button className="chip-btn square tap hit" onClick={() => moveWeek(1)} aria-label="Next week"><Icon name="chevR" size={15} /></button>
        </div>
      </div>

      <section className="card">
        <div className="note" style={{ padding: "12px 14px 10px", borderBottom: "0.5px solid var(--rule)", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1 }}>
            {state.calendarSyncedAt
              ? `From your calendars · synced ${syncedLabel(state.calendarSyncedAt)}`
              : canSync ? "Set by hand · tap Sync now to read your calendars" : "Set by hand · add calendar links in Settings to sync any day"}
          </span>
          {canSync && (
            <button className="chip-btn tap hit" disabled={syncing} onClick={sync} style={{ flexShrink: 0 }}>
              <Icon name="calendar" size={15} /> {syncing ? "Syncing…" : "Sync now"}
            </button>
          )}
        </div>
        {(syncError || warnings.length > 0) && (
          <div className="note" style={{ padding: "10px 14px", borderBottom: "0.5px solid var(--rule)", color: "var(--ink)", display: "grid", gap: 4 }}>
            {syncError && <div style={{ color: "var(--danger)" }}>{syncError}</div>}
            {warnings.map((w) => (
              <div key={w} style={{ display: "flex", gap: 6 }}><Icon name="warn" size={14} style={{ marginTop: 2, flexShrink: 0, color: "var(--amber)" }} /><span>{w}</span></div>
            ))}
          </div>
        )}
        <div className="rows">
          {DAYS.map((d) => (
            <DayRow key={`${weekOf}-${d}`} day={d} c={cfg[d]} date={fmtDay(dayDate(weekOf, d))} onToggle={(meal) => toggle(d, meal)} onSet={(patch) => setDay(d, patch)} />
          ))}
        </div>
      </section>

      <div className="scroll-x" style={{ margin: "12px -16px 0", padding: "2px 16px 4px" }}>
        {filterPills.map(([key, label]) => (
          <button key={key} className="pill tap hit" data-on={filters[key]} aria-pressed={filters[key]} onClick={() => setFilter({ [key]: !filters[key] })}>
            {label}
          </button>
        ))}
        {filters.mealPrep &&
          [2, 3].map((n) => (
            <button key={n} className="pill tap hit" data-on={filters.prepSize === n} onClick={() => setFilter({ prepSize: n })}>
              Cook for {n} days
            </button>
          ))}
      </div>

      <button className="btn tap" onClick={onPlan} disabled={!anySelected} style={{ marginTop: 14 }}>
        {state.plan ? (stale ? "Plan again · days changed" : "Plan again") : "Plan the week"}
      </button>
    </>
  );
}
