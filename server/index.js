import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { ROOT, loadData, saveLibrary, KIND_FILE } from "./data.js";
import { readState, writeState, updateState } from "./store.js";
import { approve, syncCalendar, markBooked, markEmailed, failOrder } from "./core.js";
import { sendAssistantEmail, mailReady } from "./mail.js";
import { sanitizeState } from "../src/lib/state.js";
import { recipeErrors } from "../src/lib/validate.js";
import { scanRecipe, ScanError } from "./scan.js";
import { scanFridge } from "./fridge.js";
import { startFillNow, fillNowReady, checkFillNow } from "./fill.js";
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
    const next = writeState({ ...incoming, order: current.order, booked: current.booked, history: current.history, pantry: incoming.pantry });
    return send(res, 200, { state: next });
  }

  if (route === "POST /api/approve") {
    const body = await readBody(req);
    const current = readState();
    if (body.rev !== current.rev) return send(res, 409, { state: current });
    try {
      const s = updateState((st, data) => approve(st, data));
      const assistant = s.settings.assistant || {};
      if (assistant.via === "email") {
        // Your shopping assistant fills the cart: email it the list; nothing on the Mac fills this order.
        const week = new Date(`${s.weekOf}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
        try {
          await sendAssistantEmail({ to: assistant.email, subject: `Galds: Rimi shopping list for the week of ${week}`, text: s.order.brief });
          updateState((st) => markEmailed(st, assistant.email));
          sendPush({ body: `Shopping list for the week of ${week} emailed to your assistant.` });
        } catch (e) {
          updateState((st) => failOrder(st, `Couldn't email your shopping assistant: ${e.message}`));
        }
      } else {
        // Start filling the Rimi cart right away (falls back to the scheduled task if Claude Code isn't set up).
        startFillNow();
      }
      return send(res, 200, { state: readState() });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }

  if (route === "POST /api/order/cancel") {
    return send(res, 200, { state: updateState((s) => ({ ...s, pantry: s.order.pantryBefore || s.pantry, order: { status: "none", weekOf: s.weekOf } })) });
  }

  if (route === "POST /api/order/booked") {
    const body = await readBody(req);
    try {
      return send(res, 200, { state: updateState((s) => markBooked(s, { from: body.from, to: body.to, date: body.date, source: "app" })) });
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
