import { useEffect, useState } from "react";
import { changeWeek } from "../lib/cooking.js";
import { DAYS } from "../lib/constants.js";
import { addDays, dayDate, fmtDay } from "../lib/week.js";
import { defaultCfg } from "../lib/state.js";
import { Collapse, Icon, Stepper } from "../ui.jsx";

const MEALS = [["breakfast", "Breakfast"], ["snack", "Snack"], ["dinner", "Dinner"]];

const syncedLabel = (iso) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Riga" }).format(new Date(iso));

export default function WeekCard({ state, data, update, onPlan, stale, action, server }) {
  const { cfg, filters, weekOf } = state;
  const [links, setLinks] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState(null);
  const [dayOpen, setDayOpen] = useState(null);
  const [adjust, setAdjust] = useState(false);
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
  const showSnack = DAYS.some((d) => cfg[d].snack > 0);

  const setDay = (d, patch) => update((s) => ({ ...s, cfg: { ...s.cfg, [d]: { ...s.cfg[d], ...patch } } }));
  const setFilter = (patch) => update((s) => ({ ...s, filters: { ...s.filters, ...patch } }));
  const handSet = (d) => {
    const cal = state.cfgCalendar;
    if (!cal || cal.weekOf !== weekOf) return false;
    const c = cal.cfg[d];
    return c.dinner !== cfg[d].dinner || c.breakfast !== cfg[d].breakfast || c.snack !== cfg[d].snack;
  };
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
        <span className="label" style={{ whiteSpace: "nowrap" }}>{fmtDay(weekOf)} – {fmtDay(addDays(weekOf, 6))}</span>
        <div style={{ display: "flex", gap: 6 }}>
          <button className="chip-btn square tap hit" onClick={() => moveWeek(-1)} aria-label="Previous week"><Icon name="chevL" size={15} /></button>
          <button className="chip-btn square tap hit" onClick={() => moveWeek(1)} aria-label="Next week"><Icon name="chevR" size={15} /></button>
        </div>
      </div>

      {(syncError || warnings.length > 0) && (
        <div className="note" style={{ margin: "0 6px 10px", color: "var(--ink)", display: "grid", gap: 4 }}>
          {syncError && <div style={{ color: "var(--danger)" }}>{syncError}</div>}
          {warnings.map((w) => (
            <div key={w} style={{ display: "flex", gap: 6 }}><Icon name="warn" size={14} style={{ marginTop: 2, flexShrink: 0, color: "var(--amber)" }} /><span>{w}</span></div>
          ))}
        </div>
      )}

      <section className="card">
        <div className="week-strip">
          <div className="week-legend" aria-hidden="true">
            <span />
            <span>B</span>
            {showSnack && <span>S</span>}
            <span>D</span>
          </div>
          {DAYS.map((d) => (
            <button
              key={`${weekOf}-${d}`}
              className="week-col tap"
              data-on={dayOpen === d}
              data-hand={handSet(d)}
              aria-expanded={dayOpen === d}
              aria-label={`${d} ${fmtDay(dayDate(weekOf, d))}, breakfast ${cfg[d].breakfast}, dinner ${cfg[d].dinner}${showSnack ? `, snack ${cfg[d].snack}` : ""}${handSet(d) ? ", set by hand" : ""}`}
              onClick={() => setDayOpen(dayOpen === d ? null : d)}
            >
              <span className="week-day">{d.slice(0, 1)}</span>
              <span className="week-n" data-zero={!cfg[d].breakfast}>{cfg[d].breakfast || "·"}</span>
              {showSnack && <span className="week-n" data-zero={!cfg[d].snack}>{cfg[d].snack || "·"}</span>}
              <span className="week-n week-dinner" data-zero={!cfg[d].dinner}>{cfg[d].dinner || "·"}</span>
            </button>
          ))}
        </div>
        <Collapse open={!!dayOpen}>
          {dayOpen && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 18px", padding: "4px 14px 14px" }}>
              {MEALS.map(([meal, label]) => (
                <div key={meal} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="meta" style={{ minWidth: 72 }}>{label}</span>
                  <Stepper label={`${dayOpen} ${label}`} value={cfg[dayOpen][meal]} onChange={(v) => setDay(dayOpen, { [meal]: v })} />
                </div>
              ))}
            </div>
          )}
        </Collapse>
      </section>

      {(stale || !state.plan) && (
        <button className="btn tap" onClick={onPlan} disabled={!anySelected} style={{ marginTop: 14 }}>
          {state.plan ? "Plan again · days changed" : "Plan the week"}
        </button>
      )}

      <button className="text-btn tap" aria-expanded={adjust} onClick={() => setAdjust(!adjust)} style={{ marginTop: 8 }}>
        Adjust
      </button>
      <Collapse open={adjust}>
        <div style={{ display: "grid", gap: 12, paddingTop: 8 }}>
          <div className="note" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ flex: 1 }}>
              {state.calendarSyncedAt ? `Calendars · ${syncedLabel(state.calendarSyncedAt)}` : "Days set by hand"}
            </span>
            {canSync && (
              <button className="chip-btn tap hit" disabled={syncing} onClick={sync}>
                <Icon name="calendar" size={15} /> {syncing ? "Syncing…" : "Sync now"}
              </button>
            )}
          </div>
          <div className="pill-row">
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
          {state.plan && !stale && (
            <button className="chip-btn tap hit" onClick={onPlan} disabled={!anySelected} style={{ justifySelf: "start" }}>Plan again</button>
          )}
        </div>
      </Collapse>
    </>
  );
}
