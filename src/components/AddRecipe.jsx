import { useMemo, useRef, useState } from "react";
import { CAT_ORDER } from "../lib/constants.js";
import { recipeErrors } from "../lib/validate.js";
import { Accordion, Icon } from "../ui.jsx";
import { photoToJpeg } from "../lib/photo.js";

const UNITS = ["g", "ml", "pcs", "tbsp", "tsp", "bunch", "cloves", "slices", "stalks", "sachet"];
const KINDS = [["dinner", "Dinner"], ["breakfast", "Breakfast"], ["snack", "Snack"]];
const blankRow = () => ({ n: "", q: "", u: "g", c: "Produce" });
const blankForm = () => ({ name: "", time: 30, servings: 2, veg: false, batch: false, protein: "", tags: "", steps: "" });

const slug = (name) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "recipe";

const Field = ({ label, children, style }) => (
  <label className="field" style={style}>
    <span className="note">{label}</span>
    {children}
  </label>
);

export default function AddRecipe({ data, action, server }) {
  const [kind, setKind] = useState("dinner");
  const [f, setF] = useState(blankForm);
  const [rows, setRows] = useState([blankRow(), blankRow(), blankRow()]);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState(null); // { preview, busy, notes, seafood, error }
  const fileRef = useRef(null);

  const readPhoto = async (file) => {
    if (!file) return;
    setMsg(null);
    let photo;
    try {
      photo = await photoToJpeg(file);
    } catch {
      return setScan({ error: "Couldn't open that image. Try a different photo." });
    }
    setScan({ preview: photo.preview, busy: true });
    try {
      const res = await fetch("/api/recipes/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image: photo.image, mediaType: "image/jpeg" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return setScan({ preview: photo.preview, error: json.error || "Couldn't read the recipe. Try again." });
      const d = json.draft;
      setKind(d.kind);
      setF({
        name: d.name, time: Math.round(d.time) || 30, servings: Math.max(1, Math.round(d.servings)) || 2,
        veg: d.veg, batch: d.batch, protein: d.protein, tags: d.tags.join(", "), steps: d.steps.join("\n"),
      });
      setRows([...d.ingredients.map((i) => ({ n: i.n, q: String(i.q), u: i.u, c: i.c })), blankRow()]);
      setScan({ preview: photo.preview, notes: d.notes, seafood: d.containsSeafood });
    } catch {
      setScan({ preview: photo.preview, error: "Can't reach the Galds server on your Mac." });
    }
  };

  // Every ingredient already in the library, so new recipes reuse the same name, unit and category.
  const known = useMemo(() => {
    const m = {};
    [...data.dinners, ...data.breakfasts, ...(data.snacks || [])].forEach((r) => r.ingredients.forEach((i) => (m[i.n] = m[i.n] || { u: i.u, c: i.c })));
    return m;
  }, [data]);

  const setRow = (idx, patch) =>
    setRows((rs) =>
      rs.map((r, i) => {
        if (i !== idx) return r;
        const next = { ...r, ...patch };
        if (patch.n !== undefined && known[patch.n]) Object.assign(next, known[patch.n]);
        return next;
      })
    );

  const build = () => {
    const lib = data[{ dinner: "dinners", breakfast: "breakfasts", snack: "snacks" }[kind]];
    let id = slug(f.name);
    for (let i = 2; lib.some((r) => r.id === id); i++) id = `${slug(f.name)}-${i}`;
    const scale = 2 / (Number(f.servings) || 2); // library quantities are per 2 servings
    return {
      id,
      name: f.name.trim(),
      time: Number(f.time) || 0,
      ...(kind === "dinner" ? { veg: f.veg, batch: f.batch, tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean) } : {}),
      ...(kind === "breakfast" ? { protein: f.protein.trim() || "~15 g" } : kind === "dinner" && f.protein.trim() ? { protein: f.protein.trim() } : {}),
      ingredients: rows
        .filter((r) => r.n.trim() && Number(r.q) > 0)
        .map((r) => ({ n: r.n.trim(), q: Math.round(Number(r.q) * scale * 100) / 100, u: r.u, c: r.c })),
      steps: f.steps.split("\n").map((s) => s.trim()).filter(Boolean),
    };
  };

  const save = async () => {
    const recipe = build();
    const problems = recipeErrors(recipe, kind, recipe.name || "Recipe");
    rows.forEach((r) => {
      const k = known[r.n.trim()];
      if (r.n.trim() && k && (k.u !== r.u || k.c !== r.c)) problems.push(`"${r.n}" is normally measured in ${k.u} (${k.c}) — use that so the list can merge it.`);
    });
    if (problems.length) return setMsg({ error: problems.join("\n") });
    setBusy(true);
    const res = await action("/api/recipes", { kind, recipe });
    setBusy(false);
    if (!res.ok) return setMsg({ error: res.error });
    setMsg({ ok: `Added “${recipe.name}”. It can come up from the next plan.` });
    setF(blankForm());
    setRows([blankRow(), blankRow(), blankRow()]);
    setScan(null);
  };

  const online = server === "online";
  return (
    <Accordion title="Add a recipe">
      <div style={{ display: "grid", gap: 16 }}>
        {/* A label around the input opens the iOS camera / photo picker natively, no script needed. */}
        <label className="scan-card tap-soft" data-disabled={!online || !!scan?.busy}>
          <input
            ref={fileRef} type="file" accept="image/*" className="visually-hidden" disabled={!online || !!scan?.busy}
            onChange={(e) => { readPhoto(e.target.files?.[0]); e.target.value = ""; }}
          />
          <span className="scan-thumb" data-busy={!!scan?.busy}>
            {scan?.preview ? <img src={scan.preview} alt="" /> : <Icon name="camera" size={26} stroke={1.8} />}
          </span>
          <span style={{ minWidth: 0 }}>
            <span className="h-sub" style={{ display: "block" }}>{scan?.busy ? "Reading the recipe…" : scan?.preview ? "Read another photo" : "Read from a photo"}</span>
            <span className="note" style={{ display: "block", marginTop: 2 }}>
              {online ? (scan?.busy ? "Claude is transcribing it. This takes a few seconds." : "Take or choose a photo of a handwritten or printed recipe. Claude fills in the form for you to check.") : "Connect to your Mac to read photos."}
            </span>
          </span>
        </label>
        {scan?.error && <div className="notice err">{scan.error}</div>}
        {scan?.seafood && (
          <div className="notice err" style={{ display: "flex", gap: 8 }}>
            <Icon name="warn" size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>This recipe contains fish or seafood. Galds won't save it as it is. Swap that ingredient first.</span>
          </div>
        )}
        {scan?.notes?.length > 0 && (
          <div className="notice warn">
            <b>Check before saving</b>
            <ul>{scan.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </div>
        )}
        <div className="pill-row">
          {KINDS.map(([k, label]) => (
            <button key={k} className="pill tap hit" data-on={kind === k} onClick={() => setKind(k)}>{label}</button>
          ))}
        </div>
        <Field label="Name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Vecmāmiņas kotletes" /></Field>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <Field label="Minutes"><input className="input tnum" type="number" inputMode="numeric" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></Field>
          <Field label="Serves"><input className="input tnum" type="number" inputMode="numeric" min="1" value={f.servings} onChange={(e) => setF({ ...f, servings: e.target.value })} /></Field>
        </div>
        {kind === "dinner" && (
          <>
            <div className="pill-row">
              <button className="pill tap hit" data-on={f.veg} onClick={() => setF({ ...f, veg: !f.veg })}>Vegetarian</button>
              <button className="pill tap hit" data-on={f.batch} onClick={() => setF({ ...f, batch: !f.batch })}>Keeps 2–3 days</button>
            </div>
            <Field label="Tags"><input className="input" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} placeholder="Latvian classic, comfort" /></Field>
          </>
        )}
        {kind !== "snack" && (
          <Field label="Protein per serving"><input className="input" value={f.protein} onChange={(e) => setF({ ...f, protein: e.target.value })} placeholder="~20 g" /></Field>
        )}

        <div>
          <div className="label" style={{ marginBottom: 8 }}>Ingredients for {f.servings || 2} · scaled to 2 when saved</div>
          <datalist id="known-ingredients">
            {Object.keys(known).sort().map((n) => <option key={n} value={n} />)}
          </datalist>
          <div style={{ display: "grid", gap: 10 }}>
            {rows.map((r, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 72px 92px", gap: 6 }}>
                <input className="input" list="known-ingredients" value={r.n} onChange={(e) => setRow(i, { n: e.target.value })} placeholder="Ingredient" style={{ gridColumn: "1 / -1" }} />
                <select className="input" value={r.c} onChange={(e) => setRow(i, { c: e.target.value })}>
                  {CAT_ORDER.map((c) => <option key={c}>{c}</option>)}
                </select>
                <input className="input tnum" type="number" inputMode="decimal" value={r.q} onChange={(e) => setRow(i, { q: e.target.value })} placeholder="Qty" />
                <select className="input" value={r.u} onChange={(e) => setRow(i, { u: e.target.value })}>
                  {UNITS.map((u) => <option key={u}>{u}</option>)}
                </select>
              </div>
            ))}
          </div>
          <button className="text-btn tap" onClick={() => setRows([...rows, blankRow()])} style={{ marginTop: 8 }}>+ Add ingredient</button>
        </div>

        <Field label="Method, one step per line">
          <textarea className="input" value={f.steps} onChange={(e) => setF({ ...f, steps: e.target.value })} />
        </Field>

        {msg?.error && <div className="notice err" style={{ whiteSpace: "pre-line" }}>{msg.error}</div>}
        {msg?.ok && <div className="notice ok">{msg.ok}</div>}
        <button className="btn tap" disabled={!online || busy} onClick={save}>
          {busy ? "Saving…" : online ? "Save recipe" : "Connect to your Mac to save"}
        </button>
      </div>
    </Accordion>
  );
}
