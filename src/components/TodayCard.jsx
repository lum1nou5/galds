import { Icon } from "../ui.jsx";
import { dayOf, mealsOn, recipeIn } from "../lib/cooking.js";
import { fmtWeekday } from "../lib/week.js";

const MEAL_LABEL = { breakfast: "Breakfast", snack: "Commute snack", dinner: "Dinner" };

// Today's meals from the week being cooked, with "Made" marks and "we made something else instead".
export default function TodayCard({ week, data, made, date, onMade, onInstead }) {
  const day = dayOf(week.weekOf, date);
  const meals = day ? mealsOn(week, day) : [];
  if (!meals.length) return null;
  const done = made[date] || {};
  const madeDays = (meal) => Object.keys(made).filter((d) => made[d][meal]).map((d) => dayOf(week.weekOf, d)).filter(Boolean);

  return (
    <section>
      <div className="section-head">
        <span className="label">Today · {fmtWeekday(date)}</span>
      </div>
      <div className="card rows">
        {meals.map(({ meal, group, entry }) => {
          const r = recipeIn(data, group, entry.id);
          if (!r) return null;
          const madeId = done[meal];
          const leftovers = group === "blocks" && entry.days.length > 1 && entry.days[0] !== day;
          // Dinners can only trade places with a session of the same length that hasn't started yet.
          const taken = madeDays(meal);
          const others = leftovers
            ? []
            : [...new Map(week.plan[group].filter((e) => e.id !== entry.id && (group !== "blocks" || (e.days.length === entry.days.length && !e.days.some((d) => taken.includes(d))))).map((e) => [e.id, e])).values()]
                .map((e) => recipeIn(data, group, e.id))
                .filter(Boolean);
          return (
            <div key={meal} style={{ padding: "14px 18px" }}>
              <div className="label" style={{ marginBottom: 6, color: "var(--ink-2)" }}>
                {MEAL_LABEL[meal]}
                {leftovers ? ` · leftovers from ${entry.days[0]}` : ""}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div className="h-sub" style={{ flex: 1, minWidth: 0, opacity: madeId ? 0.55 : 1 }}>{r.name}</div>
                <button className="chip-btn tap hit" data-on={!!madeId} aria-pressed={!!madeId} onClick={() => onMade(meal, madeId ? null : entry.id)} style={madeId ? { color: "var(--green-ink)", background: "var(--green-soft)" } : undefined}>
                  <Icon name="check" size={15} stroke={2.4} /> {madeId ? "Made" : "Mark made"}
                </button>
              </div>
              {!madeId && others.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <div className="note" style={{ marginBottom: 6 }}>Made something else from this week?</div>
                  <div className="pill-row">
                    {others.map((o) => (
                      <button key={o.id} className="pill sm tap hit" onClick={() => onInstead(meal, group, o.id)}>{o.name}</button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="note" style={{ margin: "8px 6px 0" }}>Picking something else swaps the two days, so the groceries you bought still cover the week.</p>
    </section>
  );
}
