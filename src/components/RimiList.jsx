import { useEffect, useRef, useState } from "react";
import { CAT_ORDER, fmtQty } from "../lib/constants.js";
import { groupRows, costSummary, buildListText, buildShareText, toBuy, listExceptions, listsMatch } from "../lib/shopping.js";
import { displayName, orderFailureCopy } from "../lib/orderCopy.js";
import { pickupAdvice } from "../lib/pickup.js";
import UsualBuys from "./UsualBuys.jsx";
import { typicalSpend } from "../lib/receipts.js";
import { Collapse, Icon, money, downloadText, copyText, useFlash } from "../ui.jsx";
import { addDays, fmtDay, fmtWeekday, todayIso } from "../lib/week.js";

const when = (iso) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Riga" }).format(new Date(iso));

function rowHint(r) {
  if (r.haveReason === "fridge") return `${fmtQty(r.fridgeQty)} ${r.u} in the fridge`;
  if (r.haveReason === "pantry") return r.pantryQty === null || r.pantryQty === undefined ? "In pantry" : `${fmtQty(r.pantryQty)} ${r.u} in pantry`;
  if (r.have) return r.extra ? "Every week" : "";
  const bits = r.extra ? ["Every week"] : [];
  if (r.extraQ) bits.push(`incl. ${fmtQty(r.extraQ)} ${r.u} weekly extra`);
  if (r.added) bits.push("Added this week");
  else if (r.addedQ) bits.push(`incl. ${fmtQty(r.addedQ)} ${r.u} added this week`);
  if (r.product?.favourites?.length) bits.push(`Favourites: ${r.product.favourites.map((f) => `${f.name.replace(/\s\d+\s?g$/, "")}${f.qty > 1 ? ` ×${f.qty}` : ""}`).join(" / ")}`);
  else if (r.product?.variety) bits.push(`${fmtQty(r.buy)} different flavours`);
  if (r.product?.preferred?.length) bits.push(`Any of: ${r.product.preferred.map((p) => p.name.split(" ").slice(0, 3).join(" ").replace(/,$/, "")).join(" / ")}`);
  if (r.pantryQty > 0) bits.push(`${fmtQty(r.pantryQty)} ${r.u} in pantry`);
  if (r.fridgeQty > 0) bits.push(`${fmtQty(r.fridgeQty)} ${r.u} in the fridge`);
  if (r.packs && r.product?.packLabel) bits.push(`${r.packs} × ${r.product.packLabel}${r.leftover > 0 ? ` · ${fmtQty(r.leftover)} ${r.u} spare` : ""}`);
  else if (r.targetKg) bits.push(`Loose · about ${String(r.targetKg).replace(".", ",")} kg${r.product?.minKg > r.targetKg ? ` (min ${String(r.product.minKg).replace(".", ",")} kg)` : ""}`);
  else if (r.product?.loose && r.product?.minKg) bits.push(`Loose · min ${String(r.product.minKg).replace(".", ",")} kg`);
  return bits.join(" · ");
}

// Shared order logic for the in-list panel and the floating bar.
function useOrder({ state, listText, server, action, nothingToBuy }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const { order, weekOf } = state;
  const current = order.weekOf === weekOf && order.status !== "none";
  const changed = current && order.text !== undefined && !listsMatch(order.text, listText) && !["filling", "placed", "sending"].includes(order.status);
  const run = async (path, body) => {
    setBusy(true);
    setError(null);
    const res = await action(path, body);
    if (!res.ok) setError(res.error);
    setBusy(false);
    return res.ok;
  };
  return {
    order, current, changed, busy, error, run,
    canSend: server === "online" && !busy && !nothingToBuy,
    showSend: !current || changed || order.status === "error",
    sendLabel: busy ? "Sending…" : changed || order.status === "error" ? "Send again" : "Send to Rimi",
  };
}

const RIMI_CART = "https://www.rimi.lv/e-veikals/lv/apskati-pirms-maksa";

// Pickup line for the list: the order's pickup day (the Sunday before a regular week) and the suggested (or booked) slot.
function pickupText(pickup, weekOf, booked, pickupDate) {
  const date = pickupDate || addDays(weekOf, -1);
  if (booked?.weekOf === weekOf) return `Pickup booked · ${slotLabel(booked)}`;
  if (!pickup || pickup.date !== date) return `Pickup ${dayWord(date)} ${fmtDay(date)}`;
  if (pickup.status === "book") {
    const advice = pickupAdvice(pickup);
    if (advice.advice === "past") return `Pickup ${dayWord(date)} · suggested time has passed`;
    if (advice.advice === "started") return `Pickup ${dayWord(date)} · book the earliest slot that still fits`;
    return `Pickup ${pickup.label} · suggested from ${pickup.from}. Tofu asks before booking; you pay`;
  }
  return `Pickup ${pickup.label} · no suggestion (${pickup.reason})`;
}

const box = (kind, icon, children) => (
  <div className={`notice ${kind}`}>
    <div className="notice-row">
      <Icon name={icon} size={18} stroke={2.2} className="notice-icon" />
      <div style={{ minWidth: 0, flex: 1 }}>{children}</div>
    </div>
  </div>
);

const dayWord = (date) => (date === todayIso() ? "Today" : date === addDays(todayIso(), 1) ? "Tomorrow" : fmtWeekday(date));
const slotLabel = (b) => `${dayWord(b.date)} ${b.from}–${b.to}`;
const parseSlot = (text) => {
  const m = /(\d\d:\d\d)\s*[–-]\s*(\d\d:\d\d)/.exec(text || "");
  return m ? { from: m[1], to: m[2] } : null;
};
const plusHours = (hhmm, h) => `${String(Math.min(23, Number(hhmm.slice(0, 2)) + h)).padStart(2, "0")}${hhmm.slice(2)}`;

function BookedCard({ booked, onChange }) {
  const cal = !booked.calendar
    ? "Goes into your Google Calendar on the next Cowork run."
    : booked.calendar.stale
      ? "Moving the event in your Google Calendar on the next Cowork run."
      : "In your Google Calendar.";
  const details = [booked.place, booked.orderNo && `order ${booked.orderNo}`, typeof booked.total === "number" && money(booked.total)].filter(Boolean);
  return box("ok", "calendar", <>
    <b>Pickup booked · <span style={{ whiteSpace: "nowrap" }}>{slotLabel(booked)}</span></b>
    <div>{details.join(" · ")}</div>
    <div className="note" style={{ marginTop: 4, color: "var(--ink)" }}>📅 {cal}</div>
    {onChange && <button className="text-btn tap" onClick={onChange} style={{ marginTop: 2 }}>Change time</button>}
  </>);
}

// "I booked it": the slot the user booked when paying, prefilled from the suggestion.
function BookForm({ initial, busy, onSave, onCancel }) {
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  return (
    <div className="notice ok">
      <b>Which slot did you book?</b>
      <div className="book-form">
        <label className="field"><span className="label">From</span><input className="input tnum" type="time" step="1800" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <span className="dash">–</span>
        <label className="field"><span className="label">To</span><input className="input tnum" type="time" step="1800" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <div className="book-actions">
        <button className="btn tap" disabled={busy || !from || !to || from >= to} onClick={() => onSave({ from, to })}>{busy ? "Saving…" : "Save"}</button>
        <button className="text-btn tap" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function OrderStatus({ o, booked, onBook }) {
  const { order, current, changed } = o;
  if (!current) return null;
  if (order.status === "approved" && !changed) {
    const r = order.runner;
    if (r?.status === "running") return box("wait", "clock", <><b>Starting the cart fill…</b><div>Claude is opening Rimi in Chrome on your Mac.</div></>);
    return box("wait", "clock", <>
      <b>Waiting for Cowork</b>
      <div>Sent {when(order.approvedAt)}. {r?.status === "unavailable" ? `Couldn't start right away (${r.reason}), so the next scheduled run fills it (09, 13, 17 or 21).` : "Cowork fills the cart within a few hours."}</div>
    </>);
  }
  if (order.status === "sending")
    return box("wait", "clock", <>
      <b>Sending to tofu…</b>
      <div>You can leave this screen. It shows sent once the email is out.</div>
    </>);
  if (order.status === "sent")
    return box("ok", "check", <>
      <b>Sent to tofu</b>
      <div>Emailed {when(order.sentAt)}. Tofu fills the cart and asks before reserving a slot. You pay in <a href={RIMI_CART} target="_blank" rel="noreferrer" className="state-ok" style={{ fontWeight: 700 }}>Rimi</a>.</div>
    </>);
  if (order.status === "manual") return null; // the checklist below says it all
  if (order.status === "filling") return box("wait", "clock", <><b>Filling your Rimi cart…</b><div>Cowork is adding the items now.</div></>);
  if (order.status === "error") {
    const copy = orderFailureCopy(order.error);
    return box("err", "warn", <><b>{copy.title}</b><div>{order.error}</div></>);
  }
  if (order.status === "filled" && order.readySource === "app" && !order.result) {
    return box("ok", "check", <>
      <b>Cart ready</b>
      <div>You marked it ready. Tofu's reply isn't read from here. You pay in <a href={RIMI_CART} target="_blank" rel="noreferrer" className="state-ok" style={{ fontWeight: 700 }}>Rimi</a>.</div>
      <div className="note" style={{ marginTop: 8, color: "var(--ink)" }}>
        Paid? Galds spots the booked slot in Rimi on the next Cowork run and adds it to your calendar, or{" "}
        <button className="text-btn tap" onClick={onBook} style={{ padding: 0 }}>enter it now</button>.
      </div>
    </>);
  }
  if (order.status === "filled") {
    const r = order.result || {};
    const lines = [...(r.substituted || []).map((s) => `${s.item} → ${s.product}`), ...(r.notFound || []).map((s) => `Missing: ${s.item}${s.reason ? ` (${s.reason})` : ""}`)];
    return box("ok", "check", <>
      <b>Cart ready{r.cartTotal ? ` · ${money(r.cartTotal)}` : ""}</b>
      <div>
        {r.added} added
        {r.substituted?.length ? ` · ${r.substituted.length} substituted` : ""}
        {r.discountCode ? ` · code ${r.discountCode}${r.discount ? ` −${money(r.discount)}` : ""}` : ""}
        {r.notFound?.length ? ` · ${r.notFound.length} missing` : ""}
      </div>
      {lines.map((l) => <div key={l} className="note" style={{ marginTop: 4, color: "var(--ink)" }}>{l}</div>)}
      <div style={{ marginTop: 8 }}>
        {r.suggestedSlot ? <>Suggested pickup: <b>{r.suggestedSlot}</b>. Book it and pay in </> : "Choose a pickup slot and pay in "}
        <a href={RIMI_CART} target="_blank" rel="noreferrer" className="state-ok" style={{ fontWeight: 700 }}>Rimi</a> to place the order.
      </div>
      <div className="note" style={{ marginTop: 8, color: "var(--ink)" }}>
        Paid? Galds spots the booked slot in Rimi on the next Cowork run and adds it to your calendar, or{" "}
        <button className="text-btn tap" onClick={onBook} style={{ padding: 0 }}>enter it now</button>.
      </div>
    </>);
  }
  if (order.status === "placed" && booked?.weekOf === order.weekOf) return <BookedCard booked={booked} onChange={onBook} />;
  return null;
}

const rimiSearch = (term) => `https://www.rimi.lv/e-veikals/lv/meklesana?query=${encodeURIComponent(term)}`;

// Shopping by hand: the sent list as a checklist with the Latvian search term for each item.
function ManualList({ order, onTick, onBook, busy }) {
  const items = order.json?.items || [];
  const got = order.got || {};
  const done = items.filter((i) => got[i.name]).length;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {box(done === items.length && items.length ? "ok" : "wait", done === items.length && items.length ? "check" : "clock", <>
        <b>Shopping it yourself · {done} of {items.length} in the cart</b>
        <div>Tap an item's search to open it in Rimi, add it, then tick it here. Book a slot and pay in <a href={RIMI_CART} target="_blank" rel="noreferrer" className="state-ok" style={{ fontWeight: 700 }}>Rimi</a> when you're done.</div>
        <div className="note" style={{ marginTop: 6, color: "var(--ink)" }}>Paid? <button className="text-btn tap" onClick={onBook} style={{ padding: 0 }}>Enter the pickup slot</button>.</div>
      </>)}
      <div className="card rows" style={{ boxShadow: "inset 0 0 0 0.5px var(--rule)" }}>
        {items.map((i) => {
          const on = !!got[i.name];
          const qty = i.packs && i.packLabel ? `${i.packs} × ${i.packLabel}` : i.targetKg ? `≈ ${String(i.targetKg).replace(".", ",")} kg` : `${fmtQty(i.need.qty)} ${i.need.unit}`;
          return (
            <div key={i.name} className="list-row" data-done={on} style={{ gap: 10 }}>
              <button className="check tap hit" data-on={on} aria-pressed={on} aria-label={`${i.name} in the cart`} disabled={busy} onClick={() => onTick(i.name, !on)}>
                <Icon name="check" size={14} stroke={2.6} />
              </button>
              <span style={{ minWidth: 0, flex: 1 }}>
                <span className="name">{i.name}</span>
                <span className="note" style={{ display: "block", marginTop: 2 }}>
                  {qty}
                  {i.search && <> · <a href={rimiSearch(i.search)} target="_blank" rel="noreferrer" className="state-ok" style={{ fontWeight: 600 }}>{i.search}</a></>}
                  {i.note ? ` · ${i.note}` : ""}
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const VIA = [["email", "Assistant"], ["claude", "Claude on Mac"], ["hand", "Myself"]];

// Who fills the cart, with what's available right now (GET /api/fill/options).
function useFillOptions(server, preferred) {
  const [opts, setOpts] = useState(null);
  const [via, setVia] = useState(null);
  useEffect(() => {
    if (server !== "online") return;
    let live = true;
    fetch("/api/fill/options").then((r) => r.json()).then((j) => live && setOpts(j)).catch(() => {});
    return () => {
      live = false;
    };
  }, [server, preferred]);
  const ok = (k) => (k === "hand" ? true : !!opts?.[k]?.ok);
  // The preferred way if it works, else the next one down the chain: Claude → email → by hand.
  const fallback = [preferred, "claude", "email", "hand"].find((k) => k && ok(k)) || "hand";
  const chosen = via && ok(via) ? via : opts ? fallback : preferred || "email";
  return { opts, via: chosen, setVia, ok };
}

function FillChooser({ f, preferred }) {
  const [open, setOpen] = useState(false);
  if (!f.opts) return null;
  const reason = (k) => f.opts[k]?.reason;
  const down = VIA.filter(([k]) => !f.ok(k));
  const quiet = f.ok(f.via) && f.via === (preferred || "email");
  if (quiet && !open) {
    return <button type="button" className="text-btn tap" onClick={() => setOpen(true)} style={{ justifySelf: "start" }}>Change who fills the cart</button>;
  }
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div className="label">Who fills the cart</div>
      <div className="pill-row" style={{ gap: 6 }}>
        {VIA.map(([k, label]) => (
          <button key={k} className="pill sm tap hit" data-on={f.via === k} aria-pressed={f.via === k} disabled={!f.ok(k)} onClick={() => f.setVia(k)}>{label}</button>
        ))}
      </div>
      {down.length > 0 && <div className="note">{down.map(([k, label]) => `${label}: ${reason(k)}`).join(" · ")}</div>}
    </div>
  );
}

// Yes or no to one pickup slot, and a note that the cart is ready. Neither one books or pays.
function SlotAsk({ state, slot, run, busy }) {
  const order = state.order || {};
  const answer = order.slotAnswer;
  const pickup = state.pickup;
  const via = state.settings?.assistant?.via;
  if (order.weekOf !== state.weekOf || !["sent", "sending", "filled"].includes(order.status)) return null;
  if (pickup?.status !== "book" && pickup?.status !== "manual") return null;
  const advice = pickup.status === "book" ? pickupAdvice(pickup) : null;
  const ask = !answer || answer.error;
  const said = () => {
    if (!answer) return null;
    if (answer.error) return answer.yes ? "The yes didn't reach tofu. Try again." : "That didn't reach tofu. Try again.";
    if (!answer.yes) return "You said not this time. Tofu will not reserve a slot.";
    if (via !== "email") return "You said yes. Saved in the app. This way of filling the cart doesn't email tofu. You still pay.";
    if (!answer.emailed) return "You said yes. Sending that to tofu…";
    return "You said yes. Tofu can reserve the slot. You still pay.";
  };
  const prompt = pickup.status === "manual"
    ? `This week you pick the slot${pickup.reason ? ` (${pickup.reason})` : ""}. Tofu will not reserve one.`
    : advice?.advice === "past" || advice?.advice === "started"
      ? "The suggested window has passed. Yes means the earliest slot that still fits, never before 12:00."
      : `Pickup ${pickup.label || ""}, ${pickup.from}–${pickup.to}. Tofu reserves one slot only if you say yes. You pay in Rimi.`;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <p className="note" style={{ margin: 0, color: answer?.error ? "var(--danger)" : "var(--ink)" }}>{said() || prompt}</p>
      {ask && pickup.status === "book" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <button className="btn tap" disabled={busy} onClick={() => run("/api/order/slot-answer", { slot, yes: true })}>Yes</button>
          <button className="btn tap" disabled={busy} onClick={() => run("/api/order/slot-answer", { slot, yes: false })} style={{ background: "var(--fill)", color: "var(--ink)" }}>Not this time</button>
        </div>
      )}
      {ask && pickup.status === "manual" && (
        <button className="btn tap" disabled={busy} onClick={() => run("/api/order/slot-answer", { slot, yes: false })}>Tell tofu not to reserve</button>
      )}
      {order.status === "sent" && (
        <button className="text-btn tap" disabled={busy} onClick={() => run("/api/order/cart-ready", { slot })} style={{ justifySelf: "start" }}>The cart is ready</button>
      )}
    </div>
  );
}

export default function RimiList({ slot = "main", state, rows, data, update, action, server, folded = false, cookJob = null }) {
  const [copied, flashCopied] = useFlash();
  const [exported, flashExported] = useFlash();
  const [shared, flashShared] = useFlash();
  // Share sheet (e.g. to your Grok app); falls back to copying where sharing isn't available.
  const shareList = async () => {
    const text = buildShareText({ rows, weekOf: state.weekOf, pickup: state.pickup, pickupDate: state.pickupDate, range: state.range, today: todayIso(), now: new Date() });
    if (navigator.share) {
      try {
        await navigator.share({ title: "Rimi shopping list", text });
        flashShared();
      } catch {
        /* cancelled */
      }
    } else {
      await copyText(text);
      flashShared();
    }
  };
  const panelRef = useRef(null);
  const [panelVisible, setPanelVisible] = useState(false);
  const { plan, cfg, settings } = state;
  const listText = buildListText({ plan, cfg, rows });
  const visible = groupRows(rows.filter((r) => !r.staple));
  const staples = rows.filter((r) => r.staple).map((r) => r.n);
  const est = costSummary(rows);
  const buyCount = toBuy(rows).length;
  const overBudget = settings.budget && est.total > settings.budget;
  const spend = slot === "main" ? typicalSpend(state.purchases?.orders) : null;
  const o = useOrder({ state, listText, server, action, nothingToBuy: buyCount === 0 });
  const f = useFillOptions(server, settings.assistant?.via);
  const send = () => o.run("/api/approve", { slot, via: f.via });
  const sendWord = o.busy ? o.sendLabel : f.via === "hand" ? "Shop it myself" : f.via === "email" ? (o.changed || o.order.status === "error" ? "Send again" : "Send to tofu") : o.sendLabel;
  const [booking, setBooking] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [foldedOpen, setFoldedOpen] = useState(false);
  const [costOpen, setCostOpen] = useState(false);
  const [openKey, setOpenKey] = useState(null);
  const { booked } = state;
  const bookedHere = booked?.weekOf === state.weekOf;
  // Last week's booked pickup is still ahead (e.g. Sunday morning, after the next week was planned).
  const bookedEarlier = slot === "main" && booked && !bookedHere && booked.weekOf !== state.bridge?.weekOf && booked.date >= todayIso() ? booked : null;
  const bookInitial = (() => {
    if (bookedHere) return { from: booked.from, to: booked.to };
    const s = parseSlot(o.order.result?.suggestedSlot);
    if (s) return s;
    const from = state.pickup?.status === "book" ? state.pickup.from : "14:00";
    return { from, to: plusHours(from, 2) };
  })();
  const listSlot = slot;
  const saveBooking = async (slot) => {
    if (await o.run("/api/order/booked", { ...slot, slot: listSlot })) setBooking(false);
  };

  // Hide the floating bar while the in-list order panel is on screen.
  useEffect(() => {
    if (!panelRef.current || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => setPanelVisible(e.isIntersecting), { threshold: 0.3 });
    io.observe(panelRef.current);
    return () => io.disconnect();
  }, [o.current, foldedOpen]);

  const toggleHave = (r) => update((s) => ({ ...s, have: { ...s.have, [r.key]: !r.have } }));
  const barState = o.current && !o.changed && o.order.status !== "error" ? o.order.status : null;
  const failure = o.order?.status === "error" ? orderFailureCopy(o.order.error) : null;
  const showCook = !!(cookJob && !o.showSend && !failure);
  const ordered = o.current;
  const exceptions = listExceptions(rows);
  const showUsual = !["filling", "placed"].includes(ordered ? o.order.status : "") && (!ordered || o.changed || listOpen);

  const renderRow = (r) => {
    const hint = rowHint(r);
    const open = openKey === r.key;
    return (
      <div key={r.key}>
        <div className="list-row" data-done={r.have}>
          <button className="check tap hit" data-on={r.have} aria-pressed={r.have} aria-label={`${r.have ? "Buy" : "Already have"} ${r.n}`} onClick={() => toggleHave(r)}>
            <Icon name="check" size={14} stroke={2.6} />
          </button>
          <button className="tap-soft" aria-expanded={open} onClick={() => setOpenKey(open ? null : r.key)} style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 0, minHeight: 44, textAlign: "left" }}>
            <span className="name" style={{ flex: 1, minWidth: 0 }}>{displayName(r.n)}</span>
            <span className="qty">{fmtQty(r.have ? r.need : r.buy)} {r.u}</span>
          </button>
        </div>
        {open && hint && <div className="note" style={{ padding: "0 16px 12px 52px" }}>{hint}</div>}
      </div>
    );
  };

  const orderPanel = (
    <section ref={panelRef} className="card card-pad" style={{ marginTop: ordered ? 0 : 18, display: "grid", gap: 12 }}>
      {booking ? (
        <BookForm initial={bookInitial} busy={o.busy} onSave={saveBooking} onCancel={() => setBooking(false)} />
      ) : (
        <>
          <OrderStatus o={o} booked={booked} onBook={() => setBooking(true)} />
          <SlotAsk state={state} slot={slot} run={o.run} busy={o.busy} />
        </>
      )}
      {!booking && o.current && o.order.status === "manual" && (
        <ManualList order={o.order} busy={o.busy} onBook={() => setBooking(true)} onTick={(name, on) => o.run("/api/order/tick", { slot, name, on })} />
      )}
      {o.showSend && server === "online" && <FillChooser f={f} preferred={settings.assistant?.via} />}
      {o.changed && <div className="notice wait">The list changed since it was sent. Send again to update it.</div>}
      {o.showSend && (
        <button className="btn tap" disabled={!o.canSend} onClick={send}>{sendWord}</button>
      )}
      {o.current && ["approved", "filling", "error", "sent", "manual"].includes(o.order.status) && !o.changed && (
        <button className="text-btn danger tap" disabled={o.busy} onClick={() => o.run("/api/order/cancel", { slot })} style={{ justifySelf: "start" }}>Cancel order</button>
      )}
      {o.error && <div className="note" style={{ color: "var(--danger)", whiteSpace: "pre-line" }}>{o.error}</div>}
      {o.showSend && (
        <p className="note" style={{ margin: 0 }}>
          {server === "online"
            ? f.via === "email"
              ? "Sends the list to tofu. Tofu asks before reserving a slot. You pay in Rimi."
              : f.via === "hand"
                ? "You shop it yourself from a checklist."
                : "Fills the Rimi cart. It never books a slot or pays."
            : server === "offline"
              ? "Offline — sending is off. Export still works."
              : "Connecting…"}
        </p>
      )}
    </section>
  );

  const glass = (
      <div className="glass-bar" data-hidden={panelVisible} aria-hidden={panelVisible} data-state={o.current && !o.changed ? o.order.status : "none"}>
        <div className="info">
          {showCook ? (
            cookJob.done ? <><b>Today's done</b>Nothing left to cook</> : <><b>{cookJob.label}</b>{cookJob.name}</>
          ) : barState === "placed" && bookedHere ? (
            booked.date < todayIso() ? <><b className="state-ok">✓ Picked up</b>{fmtWeekday(booked.date)}</> : <><b className="state-ok">✓ Pickup booked</b>{slotLabel(booked)}</>
          ) : barState === "manual" ? (
            <><b className="state-wait">Shopping by hand</b>{Object.keys(o.order.got || {}).length} of {o.order.json?.items?.length || 0} in the cart</>
          ) : barState === "sending" ? (
            <><b className="state-wait">Sending to tofu…</b>You can leave this screen</>
          ) : barState === "sent" ? (
            <><b className="state-ok">✓ Sent to tofu</b>Tofu asks before booking. You pay in Rimi</>
          ) : barState === "filled" ? (
            <><b className="state-ok">✓ Cart ready</b>{o.order.result?.cartTotal ? money(o.order.result.cartTotal) : "Check out in Rimi"}</>
          ) : barState === "approved" || barState === "filling" ? (
            <><b className="state-wait">{barState === "filling" ? "Filling cart…" : o.order.runner?.status === "running" ? "Starting…" : "Waiting for Cowork"}</b>{state.pickup?.label ? `Pickup ${state.pickup.label}` : "Within a few hours"}</>
          ) : failure ? (
            <><b className="state-err">{failure.title}</b>{failure.bar}</>
          ) : (
            <><b className="tnum">{buyCount} items</b>{buyCount > 0 ? `≈ ${money(est.total)}` : "Rimi Drive"}</>
          )}
        </div>
        {showCook && !cookJob.done ? (
          <button className="btn tap" onClick={cookJob.onMark}>Mark made</button>
        ) : showCook ? (
          <button className="btn tap" onClick={() => { setFoldedOpen(true); document.getElementById("galds-order")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Order</button>
        ) : o.showSend ? (
          <button className="btn tap" disabled={!o.canSend} onClick={send}>{sendWord}</button>
        ) : barState === "filled" ? (
          <button className="btn tap" onClick={() => { setBooking(true); panelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>I booked it</button>
        ) : (
          <button className="btn tap" onClick={() => panelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}>Details</button>
        )}
      </div>
  );

  if (folded && !foldedOpen) {
    return (
      <>
        <section className="card" id="galds-order">
          <button className="acc-head tap-soft" aria-expanded={false} onClick={() => setFoldedOpen(true)}>
            <span className="acc-title">Order</span>
            <span className="pm" />
          </button>
        </section>
        {glass}
      </>
    );
  }

  return (
    <>
      <div className="section-head" id={folded ? "galds-order" : undefined}>
        <span className="label" style={{ whiteSpace: "nowrap" }}>Rimi list</span>
        <div style={{ display: "flex", gap: 6 }}>
          <button className="chip-btn tap hit" onClick={shareList} disabled={!toBuy(rows).length} style={shared ? { color: "var(--green)" } : undefined}>
            <Icon name={shared ? "check" : "share"} size={15} /> {shared ? "Shared" : "Share"}
          </button>
          <button className="chip-btn tap hit" aria-label="Save rimi-list.txt" title="Save rimi-list.txt" onClick={() => (downloadText("rimi-list.txt", listText), flashExported())} style={exported ? { color: "var(--green)" } : undefined}>
            <Icon name={exported ? "check" : "download"} size={15} />
          </button>
          <button className="chip-btn tap hit" aria-label="Copy list" title="Copy list" onClick={async () => (await copyText(listText), flashCopied())} style={copied ? { color: "var(--green)" } : undefined}>
            <Icon name={copied ? "check" : "copy"} size={15} />
          </button>
        </div>
      </div>

      {ordered && orderPanel}

      <div style={{ margin: "0 6px 12px" }}>
        <button className="tap" aria-expanded={costOpen} onClick={() => setCostOpen(!costOpen)} style={{ textAlign: "left" }}>
          <div className="h-sub tnum">{buyCount} to buy{buyCount > 0 && <span style={{ color: "var(--ink-2)", fontWeight: 500 }}> · ≈ {money(est.total)}</span>}</div>
        </button>
        <Collapse open={costOpen}>
          <div className="note" style={overBudget ? { color: "var(--danger)" } : undefined}>
            {buyCount > 0
              ? `Incl. ${money(est.fee)} picking fee · ${est.priced} of ${est.items} priced${est.guessed ? ` · ${est.guessed} estimated` : ""}`
              : "Tick what you already have"}
            {spend && buyCount > 0 ? ` · usually ≈ ${money(spend.median)}` : ""}
          </div>
        </Collapse>
        {overBudget && <div className="note" style={{ color: "var(--danger)" }}>Over your {money(settings.budget)} budget</div>}
        <div className="note" style={{ marginTop: 2 }}>{pickupText(state.pickup, state.weekOf, booked, state.pickupDate)}</div>
      </div>

      {bookedEarlier && <div style={{ marginBottom: 14 }}><BookedCard booked={bookedEarlier} /></div>}

      {showUsual && <UsualBuys state={state} rows={rows} data={data} update={update} />}

      {!listOpen && exceptions.rows.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div className="label" style={{ margin: "0 6px 6px" }}>Worth a look</div>
          <div className="card rows">{exceptions.rows.map(renderRow)}</div>
          {exceptions.more > 0 && <div className="note" style={{ margin: "6px 6px 0" }}>{exceptions.more} more in the list</div>}
        </div>
      )}

      <button className="text-btn tap" aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)} style={{ margin: "0 6px 12px" }}>
        {listOpen ? "Hide list" : "Full list"}
      </button>
      <Collapse open={listOpen}>
        <div>
          {CAT_ORDER.filter((c) => visible[c]).map((cat) => (
            <div key={cat} style={{ marginBottom: 14 }}>
              <div className="label cat-head" style={{ margin: "0 6px 6px" }}>{cat}</div>
              <div className="card rows">{visible[cat].map(renderRow)}</div>
            </div>
          ))}
          {staples.length > 0 && <p className="note" style={{ margin: "4px 6px 0" }}>Always at home: {staples.join(", ")}.</p>}
        </div>
      </Collapse>

      {!ordered && orderPanel}

      {glass}
    </>
  );
}
