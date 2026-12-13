import { useMemo, useState } from "react";
import { usualAmount, shortName } from "../lib/receipts.js";
import { fmtQty } from "../lib/constants.js";
import { Icon } from "../ui.jsx";

// "Usual buys": things your Rimi receipts show you buy again and again (src/lib/receipts.js) that this week's
// meals don't already put on the list. One tap adds one for this week's order only (state.adds); tap again to remove.
export default function UsualBuys({ state, rows, data, update }) {
  const [all, setAll] = useState(false);
  const [hiding, setHiding] = useState(false);
  const [hint, setHint] = useState(() => { try { return !localStorage.getItem("galds-usual-hint"); } catch { return false; } });
  const dismissHint = () => { setHint(false); try { localStorage.setItem("galds-usual-hint", "1"); } catch { /* private mode */ } };
  const usual = state.purchases?.usual || [];
  const hidden = new Set(state.settings.usualHidden || []);
  const adds = state.adds?.[state.weekOf] || [];
  // Units and categories as the recipes use them, so an addition merges with the list.
  const ingredients = useMemo(() => {
    const m = {};
    for (const lib of ["dinners", "breakfasts", "snacks"]) for (const r of data?.[lib] || []) for (const i of r.ingredients) m[i.n] ??= { u: i.u, c: i.c };
    for (const e of state.settings.diet?.extras || []) m[e.n] ??= { u: e.u, c: e.c };
    return m;
  }, [data, state.settings.diet]);
  const weekly = new Set((state.settings.diet?.extras || []).filter((e) => e.on !== false).map((e) => e.n));

  const items = usual
    .filter((u) => !hidden.has(u.key) && !(u.n && weekly.has(u.n)))
    .map((u) => {
      const amount = usualAmount(u, u.n ? ingredients[u.n] : null, data?.products || {});
      const added = adds.some((a) => a.n === amount.n && a.u === amount.u);
      const row = rows.find((r) => r.n === amount.n && r.u === amount.u);
      return { u, amount, added, onList: !added && row && !row.have && row.buy > 0 };
    })
    .filter((x) => !x.onList);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, 6);

  const toggle = ({ u, amount, added }) => {
    dismissHint();
    if (hiding) return update((s) => ({ ...s, settings: { ...s.settings, usualHidden: [...(s.settings.usualHidden || []), u.key] } }));
    update((s) => {
      const list = s.adds?.[s.weekOf] || [];
      const next = added ? list.filter((a) => !(a.n === amount.n && a.u === amount.u)) : [...list, amount];
      return { ...s, adds: { ...(s.adds || {}), [s.weekOf]: next } };
    });
  };

  return (
    <section style={{ marginBottom: 16 }}>
      <div className="section-head" style={{ marginBottom: 6 }}>
        <span className="label">Usual buys</span>
        <button className="text-btn tap" onClick={() => setHiding(!hiding)}>{hiding ? "Done" : "Hide some"}</button>
      </div>
      {hint && !hiding && (
        <p className="note" style={{ margin: "0 6px 8px" }}>From recent Rimi orders. Tap to add for this week.</p>
      )}
      {hiding && <p className="note" style={{ margin: "0 6px 8px" }}>Tap one to stop suggesting it.</p>}
      <div className="usual-chips">
        {shown.map((x) => (
          <button key={x.u.key} className="pill sm tap hit usual-chip" data-on={x.added && !hiding} aria-pressed={x.added} onClick={() => toggle(x)}>
            <Icon name={hiding ? "x" : x.added ? "check" : "plus"} size={13} stroke={2.4} />
            <span>{x.u.n || shortName(x.u.name)}</span>
            <span className="usual-meta tnum">{x.added ? `${fmtQty(x.amount.q)} ${x.amount.u}` : `${x.u.times}/${x.u.of}`}</span>
          </button>
        ))}
        {items.length > 6 && (
          <button className="text-btn tap" onClick={() => setAll(!all)}>{all ? "Fewer" : `${items.length - 6} more`}</button>
        )}
      </div>
    </section>
  );
}
