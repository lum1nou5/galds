import { useEffect, useState } from "react";
import { fmtQty } from "../lib/constants.js";
import { fmtDay } from "../lib/week.js";
import { Accordion, Stepper } from "../ui.jsx";
import { dietAllows } from "../lib/diet.js";
import PushToggle from "./PushToggle.jsx";
import { DEFAULT_EMERGENCY } from "../lib/bridge.js";
import { typicalSpend, shortName } from "../lib/receipts.js";
import { money } from "../ui.jsx";

const readBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

// Rimi receipts: the invoice PDFs from Mans Rimi → prices paid, typical spend and the usual buys on the list.
function Receipts({ state, update, action, server }) {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const p = state.purchases;
  useEffect(() => {
    if (server !== "online") return;
    fetch("/api/receipts").then((r) => r.json()).then(setInfo).catch(() => {});
  }, [server, p?.updatedAt, p?.orders?.length]);
  const spend = typicalSpend(p?.orders);
  const hidden = state.settings.usualHidden || [];
  const nameOf = (key) => {
    const u = (p?.usual || []).find((x) => x.key === key);
    return u ? u.n || shortName(u.name) : key.replace(/^(ing|name):/, "");
  };
  const upload = async (e) => {
    const files = [...(e.target.files || [])].filter((f) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
    e.target.value = "";
    if (!files.length) return setMsg("Choose the invoice PDFs from Mans Rimi → Pirkumu vēsture.");
    setBusy(true);
    setMsg(null);
    try {
      const payload = await Promise.all(files.map(async (f) => ({ name: f.name, data: await readBase64(f) })));
      const res = await action("/api/receipts", { files: payload });
      if (!res.ok) return setMsg(res.error);
      const r = res.result;
      const bits = [r.added ? `${r.added} new receipt${r.added > 1 ? "s" : ""}` : "No new receipts (already imported)"];
      if (r.prices.length) bits.push(`prices updated: ${r.prices.map((x) => `${x.n} ${x.from != null ? `${money(x.from)} → ` : ""}${money(x.to)}`).join(", ")}`);
      if (r.skipped.length) bits.push(`not a Rimi receipt: ${r.skipped.join(", ")}`);
      setMsg(bits.join(" · "));
    } catch {
      setMsg("Couldn't read those files.");
    } finally {
      setBusy(false);
    }
  };
  if (server !== "online") return <div className="note">Needs the Galds server on your Mac.</div>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="note" style={{ color: "var(--ink)" }}>
        {info?.count ? `${info.count} receipts · ${fmtDay(info.first)} – ${fmtDay(info.last)}` : "No receipts yet."}
        {spend ? <><br />Typical order {money(spend.median)} (last {spend.n}: {money(spend.min)}–{money(spend.max)})</> : null}
      </div>
      <label className="chip-btn tap" style={{ minHeight: 44, justifySelf: "start", padding: "0 16px", display: "inline-flex", alignItems: "center", cursor: busy ? "default" : "pointer" }}>
        {busy ? "Reading…" : "Add receipt PDFs"}
        <input type="file" accept="application/pdf,.pdf" multiple disabled={busy} onChange={upload} style={{ display: "none" }} />
      </label>
      {msg && <div className="note" style={{ color: "var(--ink)" }}>{msg}</div>}
      {hidden.length > 0 && (
        <div>
          <div className="note" style={{ marginBottom: 6 }}>Not suggested as usual buys (tap to bring back)</div>
          <div className="pill-row">
            {hidden.map((k) => (
              <button key={k} className="pill sm tap hit" onClick={() => update((s) => ({ ...s, settings: { ...s.settings, usualHidden: (s.settings.usualHidden || []).filter((x) => x !== k) } }))}>
                {nameOf(k)} <span className="count">×</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const CAL = [["pilot", "Pilot roster (airBaltic)"], ["partner", "Partner's calendar"], ["personal", "Personal calendar (pickup slot only)"]];

// Calendar links stay on the Mac (state/calendars.json): the phone only sends them and sees which are set.
function CalendarLinks({ action, server }) {
  const [status, setStatus] = useState(null);
  const [draft, setDraft] = useState({});
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    if (server !== "online") return;
    fetch("/api/calendars").then((r) => r.json()).then((j) => setStatus(j.calendars)).catch(() => {});
  }, [server]);
  const save = async (patch) => {
    setMsg(null);
    const res = await fetch("/api/calendars", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) }).then((r) => r.json()).catch(() => ({ error: "Can't reach the Galds server on your Mac." }));
    if (res.error) return setMsg(res.error);
    setStatus(res.calendars);
    setDraft({});
    setMsg("Saved on the Mac.");
  };
  if (server !== "online") return <div className="note">Needs the Galds server on your Mac.</div>;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {CAL.map(([k, label]) => (
        <label key={k} className="field">
          <span className="note" style={{ color: "var(--ink)" }}>{label}{status?.[k] ? " · ✓ linked" : ""}</span>
          <div style={{ display: "flex", gap: 8 }}>
            <input className="input" type="url" autoCapitalize="off" autoCorrect="off" spellCheck="false" value={draft[k] ?? ""} placeholder={status?.[k] ? "Linked — paste a new link to replace" : "https://… or webcal://…"} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
            {status?.[k] && !draft[k] && <button className="chip-btn tap" style={{ minHeight: 44, padding: "0 12px" }} onClick={() => save({ [k]: "" })}>Remove</button>}
          </div>
        </label>
      ))}
      <button className="chip-btn tap" disabled={!Object.values(draft).some((v) => v.trim())} onClick={() => save(draft)} style={{ minHeight: 44, justifySelf: "start", padding: "0 16px" }}>Save links</button>
      {msg && <div className="note">{msg}</div>}
    </div>
  );
}

const Group = ({ title, hint, children }) => (
  <div style={{ paddingTop: 16, marginTop: 16, borderTop: "0.5px solid var(--rule)" }}>
    <div className="label" style={{ marginBottom: hint ? 4 : 10 }}>{title}</div>
    {hint && <div className="note" style={{ marginBottom: 10 }}>{hint}</div>}
    {children}
  </div>
);

// Removable chips plus an input to add a term.
function TermList({ terms, onChange, placeholder, locked = [] }) {
  const [v, setV] = useState("");
  const add = () => {
    const t = v.trim();
    if (t && !terms.some((x) => x.toLowerCase() === t.toLowerCase())) onChange([...terms, t]);
    setV("");
  };
  return (
    <>
      <div className="pill-row" style={{ marginBottom: 10 }}>
        {locked.map((t) => (
          <span key={t} className="pill sm" data-on="true" title="Always — allergy">{t} <span className="count">🔒</span></span>
        ))}
        {terms.map((t) => (
          <button key={t} className="pill sm tap hit" data-on="true" onClick={() => onChange(terms.filter((x) => x !== t))} aria-label={`Remove ${t}`}>
            {t} <span className="count">×</span>
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <input className="input" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder={placeholder} />
        <button className="chip-btn tap" onClick={add} style={{ minHeight: 44, padding: "0 16px" }}>Add</button>
      </div>
    </>
  );
}

export default function Settings({ state, data, update, action, server }) {
  const [staple, setStaple] = useState("");
  const { settings, pantry, ratings } = state;
  const set = (patch) => update((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  const allRecipes = [...data.dinners, ...data.breakfasts, ...(data.snacks || [])];
  const nameOf = (id) => allRecipes.find((r) => r.id === id)?.name || id;
  const rated = (kind) => Object.entries(ratings).filter(([, v]) => v === kind).map(([id]) => id);
  const addStaple = () => {
    const v = staple.trim();
    if (v && !settings.staples.some((s) => s.toLowerCase() === v.toLowerCase())) set({ staples: [...settings.staples, v] });
    setStaple("");
  };
  const diet = settings.diet;
  const setDiet = (patch) => set({ diet: { ...diet, ...patch } });
  const okDinners = data.dinners.filter((r) => dietAllows(r, diet));
  const okVeg = okDinners.filter((r) => r.veg).length;
  const okBreakfasts = data.breakfasts.filter((r) => dietAllows(r, diet)).length;
  const removeKey = (key, k) => update((s) => {
    const { [k]: _gone, ...rest } = s[key];
    return { ...s, [key]: rest };
  });

  return (
    <Accordion title="Settings & pantry">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div className="label">Household</div>
          <div className="note">People at home on a normal day</div>
        </div>
        <Stepper label="People" min={1} value={settings.household} onChange={(v) => set({ household: v })} />
      </div>

      <Group title="Calendar rules" hint="No dinner for you when duty ends after the cutoff. A check-in before the early time means a commute snack instead of breakfast.">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label className="field">
            <span className="note">Dinner cutoff</span>
            <input className="input" type="time" value={settings.dinnerCutoff} onChange={(e) => e.target.value && set({ dinnerCutoff: e.target.value })} />
          </label>
          <label className="field">
            <span className="note">Early check-in before</span>
            <input className="input" type="time" value={settings.earlyCheckin} onChange={(e) => e.target.value && set({ earlyCheckin: e.target.value })} />
          </label>
        </div>
      </Group>

      <Group title="Who fills the Rimi cart" hint="When you tap Send to Rimi.">
        <div className="pill-row" style={{ marginBottom: 10 }}>
          {[["claude", "Claude on the Mac"], ["email", "Email my shopping assistant"], ["hand", "I shop myself"]].map(([via, label]) => (
            <button key={via} className="pill sm tap hit" data-on={(settings.assistant?.via || "claude") === via} aria-pressed={(settings.assistant?.via || "claude") === via}
              disabled={via === "email" && !(settings.assistant?.email || "").includes("@")}
              onClick={() => set({ assistant: { ...(settings.assistant || {}), via } })}>{label}</button>
          ))}
        </div>
        <input className="input" type="email" inputMode="email" autoCapitalize="off" value={settings.assistant?.email || ""} placeholder="assistant@example.com"
          onChange={(e) => set({ assistant: { ...(settings.assistant || { via: "claude" }), email: e.target.value } })} aria-label="Shopping assistant email" />
        <div className="note" style={{ marginTop: 6 }}>
          {{ email: "The prepared list is emailed there; Claude doesn't fill the cart.", hand: "You get a checklist with the Latvian search terms and fill the cart yourself.", claude: "Claude fills the cart in Chrome on your Mac." }[settings.assistant?.via || "claude"]}
          {" "}If that way isn't available when you send, the list offers the next one: Claude, then email, then by hand.
        </div>
      </Group>

      <Group title="Calendar links" hint="iCal addresses, so Galds reads the calendars itself (Sync now, and food-from-tonight orders) without waiting for Sunday's Cowork run. Google Calendar: Settings → the calendar → Secret address in iCal format.">
        <CalendarLinks action={action} server={server} />
      </Group>

      <Group title="Food from tonight" hint="For a missed Sunday: an extra order for the days left this week.">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <label className="field">
            <span className="note">Latest dinner</span>
            <input className="input" type="time" value={settings.latestDinner || "20:30"} onChange={(e) => e.target.value && set({ latestDinner: e.target.value })} />
          </label>
          <label className="field">
            <span className="note">Cart to pickup, minutes</span>
            <input className="input tnum" type="number" min="30" step="15" inputMode="numeric" value={settings.fillLeadMin ?? 120} onChange={(e) => e.target.value && set({ fillLeadMin: Math.max(30, Number(e.target.value)) })} />
          </label>
        </div>
        <div className="note" style={{ margin: "14px 0 6px", color: "var(--ink)" }}>Emergency basics — long-life food added when the pantry has none. Tap to switch on or off.</div>
        <div className="pill-row">
          {(settings.emergency || DEFAULT_EMERGENCY).map((e, i, all) => (
            <button key={e.n} className="pill sm tap hit" data-on={e.on !== false} aria-pressed={e.on !== false} onClick={() => set({ emergency: all.map((x, j) => (j === i ? { ...x, on: x.on === false } : x)) })}>
              {e.n} · {fmtQty(e.q)} {e.u}
            </button>
          ))}
        </div>
      </Group>

      <Group title="Notifications on this phone">
        <PushToggle />
      </Group>

      <Group title="Dietary preferences" hint={`The planner follows these from the next plan. ${okDinners.length} of ${data.dinners.length} dinners (${okVeg} vegetarian) and ${okBreakfasts} of ${data.breakfasts.length} breakfasts fit.`}>
        <div className="note" style={{ marginBottom: 6, color: "var(--ink)" }}>Never in any meal</div>
        <TermList terms={diet.avoid} onChange={(avoid) => setDiet({ avoid })} placeholder="e.g. Pork" locked={["Fish & seafood"]} />

        <div className="note" style={{ margin: "16px 0 6px", color: "var(--ink)" }}>Only for me — kept out of shared dinners and breakfasts, fine in my commute snacks</div>
        <TermList terms={diet.mineOnly} onChange={(mineOnly) => setDiet({ mineOnly })} placeholder="e.g. Banana" />

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 16 }}>
          <div className="note" style={{ color: "var(--ink)" }}>Vegetarian dinners, at least<br /><span style={{ color: "var(--ink-2)" }}>days per week</span></div>
          <Stepper label="vegetarian dinners" min={0} max={7} value={diet.minVeg} onChange={(minVeg) => setDiet({ minVeg })} />
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14 }}>
          <div className="note" style={{ color: "var(--ink)" }}>High protein first<br /><span style={{ color: "var(--ink-2)" }}>Favours dishes with more protein per serving</span></div>
          <button className="pill sm tap hit" data-on={diet.highProtein} aria-pressed={diet.highProtein} onClick={() => setDiet({ highProtein: !diet.highProtein })}>{diet.highProtein ? "On" : "Off"}</button>
        </div>

        {diet.extras.length > 0 && (
          <>
            <div className="note" style={{ margin: "16px 0 6px", color: "var(--ink)" }}>Every week — tap to switch on or off</div>
            <div className="pill-row">
              {diet.extras.map((e, i) => (
                <button key={e.n} className="pill sm tap hit" data-on={e.on} aria-pressed={e.on} onClick={() => setDiet({ extras: diet.extras.map((x, j) => (j === i ? { ...x, on: !x.on } : x)) })}>
                  {e.n} · {fmtQty(e.q)} {e.u}{e.skipAway ? " · not on layover weeks" : ""}
                </button>
              ))}
            </div>
          </>
        )}
      </Group>

      <Group title="Always at home" hint="Never put on the Rimi list. Tap to remove.">
        <div className="pill-row" style={{ marginBottom: 10 }}>
          {settings.staples.map((s) => (
            <button key={s} className="pill sm tap hit" data-on="true" onClick={() => set({ staples: settings.staples.filter((x) => x !== s) })} aria-label={`Remove ${s}`}>
              {s} <span className="count">×</span>
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="input" value={staple} onChange={(e) => setStaple(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addStaple()} placeholder="e.g. Olive oil" />
          <button className="chip-btn tap" onClick={addStaple} style={{ minHeight: 44, padding: "0 16px" }}>Add</button>
        </div>
      </Group>

      <Group title="Rimi receipts" hint="Add the invoice PDFs from Mans Rimi (Pirkumu vēsture). Galds keeps the prices you paid, your typical spend and the things you buy again and again (Usual buys on the list). Only the products, prices and totals are kept.">
        <Receipts state={state} update={update} action={action} server={server} />
      </Group>

      <Group title="Weekly budget" hint="Optional. The list warns when the estimate goes over.">
        <label style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <input className="input tnum" type="number" min="0" step="5" inputMode="decimal" value={settings.budget ?? ""} placeholder="None" onChange={(e) => set({ budget: e.target.value ? Number(e.target.value) : null })} style={{ width: 120 }} />
          <span className="meta">€ per week</span>
        </label>
      </Group>

      <Group title="Pantry" hint="Long-life items bought through Galds and what should be left. Skipped on the list until they run out or get old.">
        {Object.keys(pantry).length === 0 && <div className="note">Nothing tracked yet. Fills in after your first order.</div>}
        <div className="rows">
          {Object.entries(pantry)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([n, p]) => (
              <div key={n} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15 }}>{n}</div>
                  <div className="note tnum">{p.qty === null ? "Plenty" : `${fmtQty(p.qty)} ${p.u}`} · bought {fmtDay(p.at)}</div>
                </div>
                <button className="chip-btn tap hit" style={{ marginLeft: "auto" }} onClick={() => removeKey("pantry", n)}>Used up</button>
              </div>
            ))}
        </div>
      </Group>

      <Group title="Ratings">
        {["love", "never"].map((kind) => (
          <div key={kind} style={{ marginBottom: 12 }}>
            <div className="note" style={{ marginBottom: 6 }}>{kind === "love" ? "Loved — suggested more often" : "Never again — not suggested"}</div>
            <div className="pill-row">
              {rated(kind).length === 0 && <span className="note" style={{ color: "var(--ink-3)" }}>None yet</span>}
              {rated(kind).map((id) => (
                <button key={id} className="pill sm tap hit" data-on={kind === "love"} onClick={() => removeKey("ratings", id)} aria-label={`Clear rating for ${nameOf(id)}`}>
                  {nameOf(id)} <span className="count">×</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </Group>
    </Accordion>
  );
}
