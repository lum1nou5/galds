import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { ROOT, loadData, saveLibrary, KIND_FILE } from "./data.js";
import { readState, writeState, updateState } from "./store.js";
import { approveSlot, cancelSlot, syncCalendar, markBooked, markSending, markManual, failOrder, finishEmail, tickItem, startBridgeIn, clearBridge, answerSlot, noteSlotEmail, markCartReady } from "./core.js";
import { withSlot, slotView, slotOf } from "../src/lib/slots.js";
import { calendarStatus, saveCalendars, syncFromLinks, thisWeekCfg } from "./calendars.js";
import { startNudges } from "./nudge.js";
import { mondayOf, todayIso, fmtWeekday } from "../src/lib/week.js";
import { buildAssistantMail } from "../src/lib/shopping.js";
import { buildSlotAnswerMail } from "../src/lib/orderCopy.js";
import { sendAssistantEmail, mailReady } from "./mail.js";
import { sanitizeState } from "../src/lib/state.js";
import { recipeErrors } from "../src/lib/validate.js";
import { scanRecipe, ScanError } from "./scan.js";
import { scanFridge } from "./fridge.js";
import { startFillNow, fillNowReady, checkFillNow } from "./fill.js";
import { importReceiptUploads, readReceipts, refreshPurchases } from "./receipts.js";
import { pushKeys, addSubscription, removeSubscription, subscriptions, sendPush } from "./push.js";

// Galds server: serves the built app (dist/) and a small JSON API. Phones reach it through Tailscale.
const PORT = Number(process.env.GALDS_PORT || 5174);
const HOST = process.env.GALDS_HOST || "127.0.0.1";
const DIST = path.join(ROOT, "dist");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

const readBody = (req, limit = 2e6) =>
  new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > limit) reject(new Error("Body too large"));
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
  });

async function api(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  if (route === "GET /api/health") return send(res, 200, { ok: true });
  if (route === "GET /api/data") return send(res, 200, loadData());
  if (route === "GET /api/state") return send(res, 200, { state: readState() });
  if (route === "GET /api/fill/ready") return send(res, 200, fillNowReady());
  if (route === "GET /api/mail/ready") return send(res, 200, mailReady());
  // How a cart can be filled right now, so the app can say so before you rely on one.
  if (route === "GET /api/fill/options") {
    const st = readState();
    const to = st.settings.assistant?.email || "";
    const mail = mailReady();
    return send(res, 200, {
      default: st.settings.assistant?.via || "claude",
      email: to.includes("@") && mail.ok ? { ok: true, to } : { ok: false, reason: !to.includes("@") ? "no assistant email in Settings" : mail.reason || "Gmail isn't set up on the Mac" },
      claude: fillNowReady(),
      hand: { ok: true },
    });
  }
  if (route === "GET /api/calendars") return send(res, 200, { calendars: calendarStatus() });
  if (route === "POST /api/calendars") {
    const body = await readBody(req);
    try {
      return send(res, 200, { calendars: saveCalendars(body) });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }
  if (route === "POST /api/calendar/sync") {
    const body = await readBody(req);
    try {
      return send(res, 200, { state: await syncFromLinks(body.weekOf || undefined) });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }
  if (route === "POST /api/bridge/start") {
    const body = await readBody(req);
    try {
      const st = readState();
      const calendarCfg = await thisWeekCfg(mondayOf(todayIso()), st.settings).catch(() => null);
      const s = updateState((x, data) => startBridgeIn(x, data, { includeTonight: typeof body.includeTonight === "boolean" ? body.includeTonight : undefined, emergency: body.emergency !== false, calendarCfg }));
      return send(res, 200, { state: s });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }
  if (route === "POST /api/bridge/clear") {
    try {
      return send(res, 200, { state: updateState((s) => clearBridge(s)) });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }
  if (route === "POST /api/order/tick") {
    const body = await readBody(req);
    try {
      return send(res, 200, { state: updateState((s) => withSlot(s, slotOf(body.slot), (v) => tickItem(v, String(body.name || ""), body.on !== false))) });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }
  if (route === "GET /api/push/key") return send(res, 200, { publicKey: pushKeys().publicKey, devices: subscriptions().length });
  if (route === "POST /api/push/subscribe") {
    const body = await readBody(req);
    try {
      return send(res, 200, { devices: addSubscription(body.subscription, body.device) });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }
  if (route === "POST /api/push/unsubscribe") {
    const body = await readBody(req);
    removeSubscription(body.endpoint);
    return send(res, 200, { ok: true });
  }
  if (route === "POST /api/push/test") return send(res, 200, await sendPush({ title: "Galds", body: "Notifications are on. You'll hear from Galds when the Rimi cart is ready." }));
  if (route === "POST /api/fill/check") return send(res, 200, { result: await checkFillNow() });

  if (route === "PUT /api/state") {
    const body = await readBody(req);
    const data = loadData();
    const current = readState(data);
    if (body.rev !== current.rev) return send(res, 409, { state: current });
    // The order, history and pantry are owned by the server; the app can't overwrite them.
    const incoming = sanitizeState({ ...body.state, rev: current.rev }, data);
    // The bridging order is started and ended on the server; the app may change its meals and ticks, not its order.
    const cb = current.bridge;
    const bridge = cb ? (incoming.bridge?.id === cb.id ? { ...incoming.bridge, order: cb.order, pickup: cb.pickup, pickupDate: cb.pickupDate, range: cb.range } : cb) : null;
    const next = writeState({ ...incoming, order: current.order, booked: current.booked, history: current.history, pantry: incoming.pantry, bridge, carry: current.carry, nudged: current.nudged });
    return send(res, 200, { state: next });
  }

  if (route === "POST /api/approve") {
    const body = await readBody(req);
    const slot = slotOf(body.slot);
    const current = readState();
    if (body.rev !== current.rev) return send(res, 409, { state: current });
    try {
      const s = updateState((st, data) => approveSlot(st, data, slot));
      const assistant = s.settings.assistant || {};
      const via = ["claude", "email", "hand"].includes(body.via) ? body.via : assistant.via || "claude";
      const v = slotView(s, slot);
      if (via === "hand") {
        // You shop it yourself from the checklist in the app.
        updateState((st) => withSlot(st, slot, markManual));
      } else if (via === "email") {
        // Tofu fills the cart from this email. The phone is not held for Gmail: the order
        // is "sending" immediately, and flips to "sent" or "error" when the message lands.
        const fmt = (iso) => fmtWeekday(iso);
        const what = v.range ? `${fmt(v.range.from)} – ${fmt(v.range.to)}${v.pickupDate === todayIso() ? ", pickup TODAY" : v.pickupDate ? `, pickup ${fmt(v.pickupDate)}` : ""}` : `the week of ${new Date(`${v.weekOf}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
        const ready = mailReady();
        const problem = !assistant.email ? "no assistant email in Settings" : !ready.ok ? ready.reason : null;
        if (problem) {
          updateState((st) => withSlot(st, slot, (x) => failOrder(x, `Couldn't email your shopping assistant: ${problem}`)));
        } else {
          const approvedAt = v.order.approvedAt;
          const to = assistant.email;
          updateState((st) => withSlot(st, slot, markSending));
          const text = buildAssistantMail({ json: v.order.json, now: new Date() });
          sendAssistantEmail({ to, subject: `Galds: Rimi shopping list for ${what}`, text })
            .then(() => {
              updateState((st) => finishEmail(st, slot, { approvedAt, to }));
              sendPush({ body: `Shopping list for ${what} is with tofu.` });
            })
            .catch((e) => {
              updateState((st) => finishEmail(st, slot, { approvedAt, error: `Couldn't email your shopping assistant: ${e.message}` }));
              sendPush({ body: "The shopping list didn't reach tofu. Open Galds and tap Send again." });
            });
        }
      } else {
        // Start filling the Rimi cart right away (falls back to the scheduled task if Claude Code isn't set up).
        startFillNow(slot);
      }
      return send(res, 200, { state: readState() });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }

  if (route === "POST /api/order/slot-answer") {
    const body = await readBody(req);
    const slot = slotOf(body.slot);
    try {
      const s = updateState((st) => withSlot(st, slot, (v) => answerSlot(v, !!body.yes)));
      const v = slotView(s, slot);
      const answer = v.order.slotAnswer;
      const assistant = s.settings?.assistant || {};
      const ready = mailReady();
      // A short yes or no only. Never the shopping list, and a failure does not fail the order.
      if (assistant.via === "email" && assistant.email && ready.ok) {
        const text = buildSlotAnswerMail({ yes: answer.yes, pickup: v.pickup, now: new Date() });
        const subject = answer.yes ? "Galds: yes, you may reserve one slot" : "Galds: do not reserve a slot";
        const at = answer.at;
        sendAssistantEmail({ to: assistant.email, subject, text })
          .then(() => updateState((st) => noteSlotEmail(st, slot, { at, emailed: true })))
          .catch((e) => updateState((st) => noteSlotEmail(st, slot, { at, error: e.message })));
      }
      return send(res, 200, { state: readState() });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }

  if (route === "POST /api/order/cart-ready") {
    const body = await readBody(req);
    try {
      return send(res, 200, { state: updateState((st) => withSlot(st, slotOf(body.slot), markCartReady)) });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }

  if (route === "POST /api/order/cancel") {
    const body = await readBody(req);
    return send(res, 200, { state: updateState((s) => cancelSlot(s, slotOf(body.slot))) });
  }

  if (route === "POST /api/order/booked") {
    const body = await readBody(req);
    try {
      return send(res, 200, { state: updateState((s) => withSlot(s, slotOf(body.slot), (v) => markBooked(v, { from: body.from, to: body.to, date: body.date, source: "app" }))) });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }

  if (route === "POST /api/calendar") {
    const body = await readBody(req);
    const { pilot, partner, personal, weekOf } = body;
    return send(res, 200, { state: updateState((s, data) => syncCalendar(s, data, { pilot, partner, personal, weekOf })) });
  }

  if (route === "POST /api/recipes/scan") {
    const body = await readBody(req, 12e6); // a resized phone photo, base64
    try {
      return send(res, 200, await scanRecipe({ image: body.image, mediaType: body.mediaType, data: loadData() }));
    } catch (e) {
      if (e instanceof ScanError) return send(res, e.status, { error: e.message });
      throw e;
    }
  }

  if (route === "POST /api/fridge/scan") {
    const body = await readBody(req, 30e6); // up to three resized phone photos, base64
    try {
      const planned = Array.isArray(body.planned) ? body.planned.filter((x) => typeof x === "string").slice(0, 120) : [];
      return send(res, 200, await scanFridge({ images: body.images, data: loadData(), planned }));
    } catch (e) {
      if (e instanceof ScanError) return send(res, e.status, { error: e.message });
      throw e;
    }
  }

  // Rimi receipts (invoice PDFs from Mans Rimi): prices paid and the usual buys.
  if (route === "GET /api/receipts") {
    const r = readReceipts();
    return send(res, 200, { count: r.length, first: r[0]?.date || null, last: r[r.length - 1]?.date || null });
  }
  if (route === "POST /api/receipts") {
    const body = await readBody(req, 40e6);
    try {
      const { state, ...result } = await importReceiptUploads(body.files);
      // New prices change the product map: send it along so the estimate updates at once.
      return send(res, 200, { ...result, state, ...(result.prices.length ? { data: loadData() } : {}) });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }

  if (route === "POST /api/recipes") {
    const { kind, recipe } = await readBody(req);
    const key = KIND_FILE[kind];
    if (!key) return send(res, 400, { errors: [`Unknown recipe kind "${kind}"`] });
    const data = loadData();
    const errors = recipeErrors(recipe, kind);
    if (data[key].some((r) => r.id === recipe.id)) errors.push(`id "${recipe.id}" already exists`);
    if (errors.length) return send(res, 400, { errors });
    saveLibrary(key, [...data[key], recipe]);
    return send(res, 200, { data: loadData() });
  }

  return send(res, 404, { error: "Not found" });
}

function serveStatic(req, res, url) {
  let file = path.join(DIST, decodeURIComponent(url.pathname));
  if (!file.startsWith(DIST)) return send(res, 403, { error: "Forbidden" });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  if (!fs.existsSync(file)) return send(res, 503, { error: "App not built — run `npm run build`" });
  const isAsset = url.pathname.startsWith("/assets/");
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": isAsset ? "public, max-age=31536000, immutable" : "no-cache" });
  fs.createReadStream(file).pipe(res);
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname.startsWith("/api/")) await api(req, res, url);
      else serveStatic(req, res, url);
    } catch (e) {
      send(res, 500, { error: e.message });
    }
  })
  .listen(PORT, HOST, () => console.log(`Galds server on http://${HOST}:${PORT}`));

// Missed-Sunday reminders (server/nudge.js).
if (process.env.GALDS_NUDGES !== "0") startNudges();
// Usual buys follow the product map: recompute them from the stored receipts on start.
try {
  refreshPurchases();
} catch (e) {
  console.error("Couldn't refresh purchases:", e.message);
}
