import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { fmtQty } from "../lib/constants.js";
import { mealPortions, mealMult, recipeCost, planDaysLabel } from "../lib/shopping.js";
import { Collapse, Icon, money, downloadText, useAfterFirstRender, useFlash } from "../ui.jsx";
import { emojiFor } from "../lib/emoji.js";
import { ingKey } from "../lib/constants.js";
import { stepped, stepFor, ADDED } from "../lib/tweaks.js";
import { CAT_ORDER } from "../lib/constants.js";

const UNITS = ["g", "ml", "pcs", "tbsp", "tsp", "bunch", "cloves", "slices", "stalks", "sachet"];
import { mentionsSeafood } from "../lib/validate.js";
import { dietAllows } from "../lib/diet.js";

const MEAL_OF = { blocks: "dinner", breakfasts: "breakfast", snacks: "snack" };

const recipeText = (r, mult, label) => {
  const lines = [r.name, `${r.time} min · ${label}`, "", "INGREDIENTS"];
  r.ingredients.forEach((i) => lines.push(`• ${i.n} — ${fmtQty(i.q * mult)} ${i.u}`));
  lines.push("", "METHOD");
  r.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  return lines.join("\n");
};

// One ingredient line: name, amount, and (when editable) − / + and swap on the right.
function IngredientRow({ orig, ing, tweak, mult, products, editable, alternatives, diet, shared, onTweak, onReset, added = false, onRemove }) {
  const [swapping, setSwapping] = useState(false);
  const [other, setOther] = useState("");
  const [otherErr, setOtherErr] = useState(null);
  const shown = ing.q * mult;
  const off = !!tweak?.off;
  const change = (dir) => onTweak({ q: stepped(shown, ing.u, dir, mult) });
  const pickOther = () => {
    const n = other.trim();
    if (!n) return;
    if (mentionsSeafood(n)) return setOtherErr("No fish or seafood — shellfish allergy in the household.");
    if (!dietAllows({ ingredients: [{ n }] }, diet, { shared })) return setOtherErr("That's on your never list in Settings.");
    onTweak({ to: { n, u: orig.u, c: orig.c }, off: false });
    setOther("");
    setOtherErr(null);
    setSwapping(false);
  };
  const changedNote = added ? "Your addition" : tweak && (off ? "Removed" : tweak.to ? `Instead of ${orig.n}` : `Recipe: ${fmtQty(orig.q * mult)} ${orig.u}`);
  return (
    <div className="ing">
      <div className="ing-row" data-off={off}>
        <span className="ing-name">
          <span className="emoji item-emoji" aria-hidden="true">{emojiFor(ing, products)}</span>
          <span style={{ minWidth: 0 }}>
            <span className="ing-label">{ing.n}</span>
            {changedNote && (
              <span className="note" style={{ display: "block" }}>
                {changedNote}
                {editable && !added && <> · <button className="text-btn tap" onClick={onReset} style={{ padding: 0, fontSize: "inherit" }}>{off ? "undo" : "reset"}</button></>}
              </span>
            )}
          </span>
        </span>
        <span className="tnum ing-qty">{off ? "—" : `${fmtQty(shown)} ${ing.u}`}</span>
        {editable && (off ? (
          <span className="ing-tools">
            <button className="icon-btn tap hit" onClick={() => onTweak({ off: false })} aria-label={`Put ${ing.n} back`}><Icon name="undo" size={14} stroke={2.2} /></button>
          </span>
        ) : (
          <span className="ing-tools">
            <button className="icon-btn tap hit" disabled={shown <= stepFor(shown - 0.001, ing.u)} onClick={() => change(-1)} aria-label={`Less ${ing.n}`}><Icon name="minus" size={14} stroke={2.4} /></button>
            <button className="icon-btn tap hit" onClick={() => change(1)} aria-label={`More ${ing.n}`}><Icon name="plus" size={14} stroke={2.4} /></button>
            {!added && (
              <button className="icon-btn tap hit" data-on={swapping} aria-expanded={swapping} onClick={() => setSwapping(!swapping)} aria-label={`Replace ${ing.n}`}><Icon name="swap" size={14} stroke={2.2} /></button>
            )}
            <button className="icon-btn tap hit" onClick={() => (added ? onRemove() : (onTweak({ off: true }), setSwapping(false)))} aria-label={`Remove ${ing.n}`}><Icon name="x" size={14} stroke={2.4} /></button>
          </span>
        ))}
      </div>
      {editable && !added && (
        <Collapse open={swapping && !off}>
          <div className="swap-panel">
            <div className="label" style={{ marginBottom: 8 }}>Replace {ing.n.toLowerCase()} with</div>
            <div className="pill-row">
              {alternatives.slice(0, 10).map((a) => (
                <button key={a.n} className="pill sm tap hit" onClick={() => (onTweak({ to: a, off: false }), setSwapping(false))}>{a.n}</button>
              ))}
              {tweak?.to && <button className="pill sm tap hit" onClick={() => (onTweak({ to: { n: orig.n }, off: false }), setSwapping(false))}>{orig.n}</button>}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <input className="input" value={other} onChange={(e) => (setOther(e.target.value), setOtherErr(null))} onKeyDown={(e) => e.key === "Enter" && pickOther()} placeholder={`Something else (in ${orig.u})`} />
              <button className="chip-btn tap" onClick={pickOther} style={{ minHeight: 44, padding: "0 16px" }}>Use</button>
            </div>
            {otherErr && <div className="note" style={{ color: "var(--danger)", marginTop: 6 }}>{otherErr}</div>}
          </div>
        </Collapse>
      )}
    </div>
  );
}

// "+" under the ingredients: add your own ingredient. Known names take the library's unit and category.
const BLANK_ADD = { n: "", q: "1", u: "pcs", c: "Pantry", unitSet: false };

function AddIngredient({ known, mult, portions, diet, shared, onAdd }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(BLANK_ADD);
  const [err, setErr] = useState(null);
  const panelRef = useRef(null);
  const nameRef = useRef(null);
  const match = known.get(f.n.trim().toLowerCase());
  // Unit: what you picked, else the unit your recipes use for this name, else pieces.
  const unit = f.unitSet ? f.u : match?.u || f.u;
  const qty = Number(String(f.q).replace(",", "."));
  // Open, focus and scroll in the same tap: iOS only raises the keyboard for focus inside a user gesture.
  const openForm = () => {
    flushSync(() => setOpen(true));
    nameRef.current?.focus({ preventScroll: true });
    panelRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const step = (dir) => {
    const cur = qty > 0 ? qty : 0;
    const st = stepFor(dir < 0 ? cur - 0.001 : cur, unit);
    const next = Math.max(st, Math.round((cur + dir * st) / st) * st);
    setF({ ...f, q: String(Math.round(next * 100) / 100) });
    setErr(null);
  };
  const setUnit = (u) => {
    // Switching between weights and pieces resets the amount to a sensible start.
    const toWeight = u === "g" || u === "ml";
    const wasWeight = unit === "g" || unit === "ml";
    setF({ ...f, u, unitSet: true, q: toWeight === wasWeight ? f.q : toWeight ? "100" : "1" });
  };
  const add = () => {
    const n = (match?.n || f.n).trim();
    if (!n) return setErr("Name the ingredient.");
    if (!(qty > 0)) return setErr("Enter an amount.");
    if (mentionsSeafood(n)) return setErr("No fish or seafood — shellfish allergy in the household.");
    if (!dietAllows({ ingredients: [{ n }] }, diet, { shared })) return setErr("That's on your never list in Settings.");
    onAdd({ n, q: Math.round((qty / (mult || 1)) * 100) / 100, u: unit, c: match?.c || f.c });
    setF(BLANK_ADD);
    setErr(null);
    setOpen(false);
  };
  if (!open)
    return (
      <div className="ing-add">
        <button className="icon-btn tap hit" onClick={openForm} aria-label="Add an ingredient"><Icon name="plus" size={14} stroke={2.4} /></button>
      </div>
    );
  return (
    <div ref={panelRef} className="swap-panel" style={{ marginTop: 8, scrollMarginBottom: 320 }}>
      <div className="label" style={{ marginBottom: 8 }}>Add an ingredient</div>
      <input className="input" list="galds-ingredients" value={f.n} onChange={(e) => (setF({ ...f, n: e.target.value }), setErr(null))} placeholder="e.g. Canned peas" ref={nameRef} enterKeyHint="done" onKeyDown={(e) => e.key === "Enter" && add()} />
      <div className="add-qty">
        <button className="icon-btn tap hit" onClick={() => step(-1)} disabled={!(qty > stepFor(qty - 0.001, unit))} aria-label="Less"><Icon name="minus" size={14} stroke={2.4} /></button>
        <input className="input tnum" type="number" min="0" inputMode="decimal" value={f.q} onChange={(e) => (setF({ ...f, q: e.target.value }), setErr(null))} aria-label="Amount" onKeyDown={(e) => e.key === "Enter" && add()} />
        <button className="icon-btn tap hit" onClick={() => step(1)} aria-label="More"><Icon name="plus" size={14} stroke={2.4} /></button>
        <select className="input" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unit">{UNITS.map((u) => <option key={u}>{u}</option>)}</select>
      </div>
      {!match && (
        <select className="input" value={f.c} onChange={(e) => setF({ ...f, c: e.target.value })} aria-label="Shop section" style={{ marginTop: 8 }}>{CAT_ORDER.map((c) => <option key={c}>{c}</option>)}</select>
      )}
      <div className="note" style={{ marginTop: 6 }}>For all {portions} portion{portions === 1 ? "" : "s"}{unit === "pcs" ? ", e.g. 1 can or 1 pack" : ""}.</div>
      {err && <div className="note" style={{ color: "var(--danger)", marginTop: 6 }}>{err}</div>}
      <div style={{ display: "flex", gap: 14, alignItems: "center", marginTop: 10 }}>
        <button className="chip-btn tap" onClick={add} style={{ minHeight: 40, padding: "0 18px" }}>Add</button>
        <button className="text-btn tap" onClick={() => (setOpen(false), setErr(null), setF(BLANK_ADD))}>Cancel</button>
      </div>
    </div>
  );
}

export default function MealCard({ group, entry, recipe: r, base, tweaks, cfg, products, rating, locked, onSwap, onLock, onRate, onTweak, onReset, onAdd, onUpdateAdded, onRemoveAdded, alternativesFor, knownIngredients, diet, readOnly = false, editable = false }) {
  const [open, setOpen] = useState(false);
  const [saved, flashSaved] = useFlash();
  const afterFirst = useAfterFirstRender();
  const meal = MEAL_OF[group];
  const dinner = group === "blocks";
  const multi = dinner && entry.days.length > 1;
  const n = mealPortions(entry, cfg, meal, r);
  const mult = mealMult(entry, cfg, meal, r);
  const perDay = entry.days.map((d) => `${d} ×${cfg[d][meal]}`).join(" · ");
  const cost = recipeCost(r, products);
  const label = `${n} portions${multi ? ` over ${entry.days.length} days` : ""}`;

  const allSame = entry.days.every((d) => cfg[d][meal] === cfg[entry.days[0]][meal]);
  const who = allSame ? `${n} portion${n === 1 ? "" : "s"}` : perDay;
  const meta = dinner
    ? [`${r.time} min`, r.protein && `${r.protein} protein`, who, cost.known >= Math.ceil(cost.of / 2) && `≈ ${money(cost.total * mult)}`]
    : group === "breakfasts"
      ? [`${r.time} min`, `${r.protein} protein`, who]
      : ["Grab & go", who];

  return (
    <article className="card" style={locked ? { boxShadow: "inset 0 0 0 1.5px var(--ink), var(--shadow)" } : undefined}>
      <div key={r.id} className={afterFirst.current ? "fade-up" : undefined}>
        <button className="tap-soft" aria-expanded={open} onClick={() => setOpen(!open)} style={{ display: "flex", width: "100%", textAlign: "left", gap: 12, padding: "16px 18px 12px", alignItems: "flex-start" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="label" style={{ color: dinner ? "var(--accent)" : "var(--ink-2)", marginBottom: 6, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <span>{dinner ? planDaysLabel(entry.days) : entry.days.join(" · ")}</span>
              {multi && <span style={{ color: "var(--ink-2)" }}>Cook {entry.days[0]} · {n} portions</span>}
              {locked && <span style={{ color: "var(--ink)" }}>Locked</span>}
            </div>
            <div className={dinner ? "h-meal" : "h-sub"}>
              {r.name}
              {rating === "love" && <Icon name="heart" size={15} fill="currentColor" stroke={0} style={{ color: "var(--accent)", marginLeft: 6, verticalAlign: -1 }} />}
            </div>
            <div className="meta" style={{ marginTop: 5 }}>{meta.filter(Boolean).join(" · ")}</div>
          </div>
          <span className="pm" style={{ marginTop: 4, color: "var(--ink-2)" }} aria-hidden="true" />
        </button>

        {!readOnly && <div style={{ display: "flex", gap: 8, padding: "0 18px 16px" }}>
          <button className="chip-btn tap hit" onClick={onSwap}>
            <Icon name="swap" size={15} /> Swap
          </button>
          <button className="chip-btn tap hit" aria-expanded={open} aria-label="Meal options" onClick={() => setOpen(!open)} style={{ marginLeft: "auto" }}>···</button>
        </div>}

        <Collapse open={open}>
          <div style={{ borderTop: "0.5px solid var(--rule)", padding: "16px 18px 18px" }}>
            {!readOnly && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
                {dinner && (
                  <button className="chip-btn tap hit" data-on={locked} aria-pressed={locked} onClick={onLock} title="Keep this meal when planning again">
                    <Icon name={locked ? "lock" : "unlock"} size={15} /> {locked ? "Locked" : "Lock"}
                  </button>
                )}
                <button className="chip-btn tap hit" data-on={rating === "love"} aria-pressed={rating === "love"} onClick={() => onRate(rating === "love" ? null : "love")}>
                  <Icon name="heart" size={15} fill={rating === "love" ? "currentColor" : "none"} /> Loved it
                </button>
                <button className="chip-btn tap hit" onClick={() => onRate("never")} title="Never suggest this again (undo in Settings)">Never again</button>
              </div>
            )}
            {readOnly && (
              <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                <button className="chip-btn tap hit" data-on={rating === "love"} aria-pressed={rating === "love"} onClick={() => onRate(rating === "love" ? null : "love")}>
                  <Icon name="heart" size={15} fill={rating === "love" ? "currentColor" : "none"} /> Loved it
                </button>
              </div>
            )}
            <div className="label" style={{ marginBottom: 8 }}>Ingredients · {n} portions</div>
            <div className="rows" style={{ marginBottom: 18 }}>
              {(base || r).ingredients.map((orig, idx) => {
                const tweak = tweaks?.[ingKey(orig)];
                const ing = tweak && !tweak.off ? { ...orig, ...(tweak.to || {}), q: typeof tweak.q === "number" ? tweak.q : orig.q } : orig;
                return (
                  <IngredientRow
                    key={idx}
                    orig={orig}
                    ing={ing}
                    tweak={tweak}
                    mult={mult}
                    products={products}
                    editable={editable}
                    diet={diet}
                    shared={group !== "snacks"}
                    alternatives={editable ? alternativesFor(orig) : []}
                    onTweak={(patch) => onTweak(orig, patch)}
                    onReset={() => onReset(orig)}
                  />
                );
              })}
              {(base ? tweaks?.[ADDED] || [] : []).map((a, idx) => (
                <IngredientRow
                  key={`add-${idx}`}
                  added
                  orig={a}
                  ing={a}
                  mult={mult}
                  products={products}
                  editable={editable}
                  diet={diet}
                  shared={group !== "snacks"}
                  onTweak={(patch) => onUpdateAdded(idx, patch)}
                  onRemove={() => onRemoveAdded(idx)}
                />
              ))}
              {editable && <AddIngredient known={knownIngredients} mult={mult} portions={n} diet={diet} shared={group !== "snacks"} onAdd={onAdd} />}
            </div>
            <div className="label" style={{ marginBottom: 8 }}>Method</div>
            <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 10 }}>
              {[...r.steps, ...(multi ? [`Cool leftovers quickly, refrigerate, and reheat thoroughly on the following day${entry.days.length > 2 ? "s" : ""}.`] : [])].map((s, i) => (
                <li key={i} style={{ display: "flex", gap: 12, fontSize: 15, lineHeight: 1.45 }}>
                  <span className="label tnum" style={{ color: "var(--ink-3)", paddingTop: 2 }}>{String(i + 1).padStart(2, "0")}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 18 }}>
              <button
                className="chip-btn tap hit"
                style={{ marginLeft: "auto", color: saved ? "var(--green)" : undefined }}
                onClick={() => {
                  downloadText(`${r.id}-recipe.txt`, recipeText(r, mult, label));
                  flashSaved();
                }}
              >
                <Icon name={saved ? "check" : "download"} size={15} /> {saved ? "Saved" : "Save"}
              </button>
            </div>
          </div>
        </Collapse>
      </div>
    </article>
  );
}
