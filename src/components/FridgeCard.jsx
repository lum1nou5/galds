import { useRef, useState } from "react";
import { fmtQty, ingKey } from "../lib/constants.js";
import { Collapse, Icon } from "../ui.jsx";
import { emojiFor } from "../lib/emoji.js";
import { photoToJpeg } from "../lib/photo.js";
import { buildFridge, fridgeActive, reservedThisWeek } from "../lib/fridge.js";
import { fmtWeekday, todayIso } from "../lib/week.js";

const CONF = { high: null, medium: "estimate", low: "check this" };
const MAX_PHOTOS = 3;

// "Scan the fridge": photos → Claude's list of leftovers → you check it → next week's list buys less.
// week: on the "This week" tab of a food-from-tonight order. The scan then counts fully for this week's list,
// and onSaveWeek(items, unmatched, replan) saves it (and can plan the rest of the week again from tonight).
export default function FridgeCard({ state, library, rows, update, server, onPlanAround, canReplan, week = false, onSaveWeek }) {
  const fileRef = useRef(null);
  const [scan, setScan] = useState(null); // { busy, previews, items, unmatched, notes, error }
  const [open, setOpen] = useState(false);
  const today = todayIso();
  const online = server === "online";
  const saved = fridgeActive(state.fridge, today) ? state.fridge : null;
  const products = library.products || {};
  const reserved = reservedThisWeek(state, library, today);

  const pick = async (e) => {
    const files = [...(e.target.files || [])].slice(0, MAX_PHOTOS);
    e.target.value = "";
    if (!files.length) return;
    setScan({ busy: true, previews: [] });
    try {
      const photos = await Promise.all(files.map((f) => photoToJpeg(f)));
      setScan({ busy: true, previews: photos.map((p) => p.preview) });
      const res = await fetch("/api/fridge/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ images: photos.map((p) => ({ image: p.image, mediaType: "image/jpeg" })), planned: rows.map((r) => r.n) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Couldn't read the photos.");
      setScan({ busy: false, previews: photos.map((p) => p.preview), items: json.items.map((i) => ({ ...i, keep: true })), unmatched: json.unmatched, notes: json.notes });
    } catch (err) {
      setScan((s) => ({ ...(s || {}), busy: false, error: err.message === "Failed to fetch" ? "Can't reach the Galds server on your Mac." : err.message }));
    }
  };

  const setItem = (idx, patch) => setScan((s) => ({ ...s, items: s.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) }));
  const save = (replan) => {
    const items = scan.items.filter((i) => i.keep && i.seen > 0).map(({ keep, ...i }) => i);
    if (week) {
      onSaveWeek(items, scan.unmatched || [], replan);
      setScan(null);
      return;
    }
    update((s) => ({ ...s, fridge: buildFridge({ items, unmatched: scan.unmatched || [], reserved: reservedThisWeek(s, library, today), today }) }));
    setScan(null);
    if (replan) setTimeout(onPlanAround, 0);
  };
  const clear = () => update((s) => ({ ...s, fridge: null }));

  const reviewing = scan && !scan.busy && scan.items;
  const counted = saved ? saved.items.map((i) => (week ? { ...i, q: i.seen ?? i.q } : i)).filter((i) => i.q > 0) : [];

  return (
    <section>
      <div className="section-head">
        <span className="label">Fridge check</span>
        {saved && !reviewing && <span className="label" style={{ color: "var(--ink-3)" }}>{fmtWeekday(saved.date)}</span>}
      </div>
      <div className="card card-pad" style={{ display: "grid", gap: 12 }}>
        {!reviewing && (
          <label className="scan-card tap-soft" data-disabled={!online || !!scan?.busy}>
            <input ref={fileRef} type="file" accept="image/*" multiple className="visually-hidden" disabled={!online || !!scan?.busy} onChange={pick} />
            <span className="scan-thumb" data-busy={!!scan?.busy}>
              {scan?.previews?.[0] ? <img src={scan.previews[0]} alt="" /> : <Icon name="camera" size={26} stroke={1.8} />}
            </span>
            <span style={{ minWidth: 0 }}>
              <span className="h-sub" style={{ display: "block" }}>{scan?.busy ? "Looking in the fridge…" : saved ? "Scan again" : "Scan the fridge"}</span>
              <span className="note" style={{ display: "block", marginTop: 3 }}>
                {!online
                  ? "Connect to your Mac to read photos."
                  : scan?.busy
                    ? "Estimating what's left."
                    : saved
                      ? "Up to 3 photos."
                      : week
                        ? `Up to ${MAX_PHOTOS} photos. You check the amounts, then the rest of this week is planned around them.`
                        : `Up to ${MAX_PHOTOS} photos. You check the amounts, then next week's list buys less.`}
              </span>
            </span>
          </label>
        )}
        {scan?.error && <div className="notice err">{scan.error}</div>}

        {reviewing && (
          <>
            <div style={{ display: "flex", gap: 6 }}>
              {scan.previews.map((p, i) => <img key={i} src={p} alt="" style={{ width: 52, height: 52, objectFit: "cover", borderRadius: 10 }} />)}
            </div>
            <div className="note" style={{ color: "var(--ink)" }}>
              {scan.items.length ? "Check the amounts. Untick anything that's wrong or already promised to something else." : "Nothing from your recipes was recognised."}
            </div>
            <div className="rows">
              {scan.items.map((it, idx) => {
                const keepBack = reserved[ingKey(it)];
                return (
                  <div key={it.n} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", opacity: it.keep ? 1 : 0.45 }}>
                    <button className="check tap hit" data-on={it.keep} aria-pressed={it.keep} aria-label={`${it.keep ? "Leave out" : "Include"} ${it.n}`} onClick={() => setItem(idx, { keep: !it.keep })}>
                      <Icon name="check" size={14} stroke={2.6} />
                    </button>
                    <span className="emoji item-emoji" aria-hidden="true">{emojiFor(it, products)}</span>
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <span style={{ fontSize: 15 }}>{it.n}</span>
                      <span className="note" style={{ display: "block", marginTop: 1 }}>
                        {[
                          CONF[it.confidence] && <span key="c" style={{ color: it.confidence === "low" ? "var(--amber-ink)" : undefined }}>{CONF[it.confidence]}</span>,
                          it.useSoon && <span key="u" style={{ color: "var(--amber-ink)" }}>use soon</span>,
                          it.note && <span key="n">{it.note}</span>,
                          keepBack && <span key="k">{fmtQty(Math.min(it.seen, keepBack.q))} {it.u} kept for {keepBack.for.join(", ")}</span>,
                        ]
                          .filter(Boolean)
                          .reduce((acc, el, i) => (i ? [...acc, " · ", el] : [el]), [])}
                      </span>
                    </span>
                    <input
                      className="input tnum"
                      type="number"
                      min="0"
                      step={["g", "ml"].includes(it.u) ? 10 : 1}
                      inputMode="decimal"
                      value={it.seen}
                      onChange={(e) => setItem(idx, { seen: Math.max(0, Number(e.target.value) || 0) })}
                      style={{ width: 76, minHeight: 36, padding: "6px 10px", textAlign: "right" }}
                      aria-label={`${it.n} amount`}
                    />
                    <span className="meta" style={{ width: 40 }}>{it.u}</span>
                  </div>
                );
              })}
            </div>
            {scan.unmatched?.length > 0 && (
              <div className="note">Also seen (not in your recipes): {scan.unmatched.map((u) => (u.note ? `${u.name} (${u.note})` : u.name)).join(", ")}.</div>
            )}
            {scan.notes?.length > 0 && <div className="note">{scan.notes.join(" ")}</div>}
            <div style={{ display: "grid", gap: 8 }}>
              {week ? (
                <>
                  <button className="btn tap" disabled={!scan.items.some((i) => i.keep)} onClick={() => save(true)}>Plan from tonight around this</button>
                  <button className="chip-btn tap" disabled={!scan.items.some((i) => i.keep)} onClick={() => save(false)} style={{ minHeight: 44, justifyContent: "center" }}>
                    Keep the meals, just buy less
                  </button>
                </>
              ) : (
                <button className="btn tap" disabled={!scan.items.some((i) => i.keep)} onClick={() => save(false)}>Use for next week's list</button>
              )}
              {!week && canReplan && (
                <button className="chip-btn tap" disabled={!scan.items.some((i) => i.keep)} onClick={() => save(true)} style={{ minHeight: 44, justifyContent: "center" }}>
                  Use and re-plan around the leftovers
                </button>
              )}
              <button className="text-btn tap" onClick={() => setScan(null)} style={{ justifySelf: "start" }}>Cancel</button>
            </div>
          </>
        )}

        {saved && !reviewing && (
          <>
            <button className="text-btn tap" aria-expanded={open} onClick={() => setOpen(!open)} style={{ justifySelf: "start", color: "var(--ink)" }}>
              {counted.length
                ? `${counted.length} leftover${counted.length === 1 ? "" : "s"}${counted.some((i) => i.useSoon) ? ` · ${counted.filter((i) => i.useSoon).length} use soon` : ""}`
                : "Nothing counted"}
            </button>
            <Collapse open={open}>
              <div style={{ display: "grid", gap: 12 }}>
                <div className="note" style={{ color: "var(--ink)" }}>
                  {week
                    ? counted.length
                      ? "Counted for this week. Next week gets what's left over."
                      : "Nothing from the fridge check is counted."
                    : counted.length
                      ? "Taken off next week's list."
                      : "Everything seen is needed for the rest of this week, so nothing comes off next week's list."}
                </div>
                {counted.length > 0 && (
                  <div className="pill-row">
                    {counted.map((i) => (
                      <span key={i.n} className="pill sm" title={i.note || undefined} style={i.useSoon ? { boxShadow: "inset 0 0 0 1px var(--amber)" } : undefined}>
                        <span className="emoji" aria-hidden="true">{emojiFor(i, products)}</span> {i.n} · {fmtQty(i.q)} {i.u}
                      </span>
                    ))}
                  </div>
                )}
                <button className="text-btn tap" onClick={clear} style={{ justifySelf: "start" }}>Clear fridge check</button>
              </div>
            </Collapse>
          </>
        )}
      </div>
    </section>
  );
}
