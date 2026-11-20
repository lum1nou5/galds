import fs from "node:fs";
import path from "node:path";
import webpush from "web-push";
import { STATE_DIR } from "./store.js";
import { secret } from "./scan.js";

// Phone notifications through Web Push (the Galds home-screen app on iPhone, iOS 16.4+).
// Keys and subscriptions live in state/ (never committed). Payloads are encrypted end to end;
// Apple's push service only relays them.

const KEYS = path.join(STATE_DIR, "push-keys.json");
const SUBS = path.join(STATE_DIR, "push-subs.json");
// VAPID subject: your Tailscale https address or a mailto: link, as PUSH_SUBJECT in state/secrets.env.
const subject = () => secret("PUSH_SUBJECT") || "mailto:galds@localhost";

const readJson = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return fallback;
  }
};
const writePrivate = (f, v) => {
  fs.writeFileSync(f, JSON.stringify(v, null, 2));
  fs.chmodSync(f, 0o600);
};

export function pushKeys() {
  let k = readJson(KEYS, null);
  if (!k?.publicKey || !k?.privateKey) {
    k = webpush.generateVAPIDKeys();
    writePrivate(KEYS, k);
  }
  return k;
}

export const subscriptions = () => readJson(SUBS, []);

export function addSubscription(sub, device = "") {
  if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error("Not a push subscription");
  const list = subscriptions().filter((s) => s.endpoint !== sub.endpoint);
  list.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, device: String(device).slice(0, 80), at: new Date().toISOString() });
  writePrivate(SUBS, list);
  return list.length;
}

export function removeSubscription(endpoint) {
  writePrivate(SUBS, subscriptions().filter((s) => s.endpoint !== endpoint));
}

// Sends to every subscribed phone. Expired subscriptions are dropped. Never throws.
export async function sendPush({ title = "Galds", body, url = "/", tag = "galds" }) {
  const list = subscriptions();
  if (!list.length) return { sent: 0 };
  const { publicKey, privateKey } = pushKeys();
  webpush.setVapidDetails(subject(), publicKey, privateKey);
  const payload = JSON.stringify({ title, body: String(body).slice(0, 240), url, tag });
  let sent = 0;
  const gone = [];
  await Promise.all(
    list.map(async (s) => {
      try {
        await webpush.sendNotification(s, payload, { TTL: 6 * 3600, urgency: "high" });
        sent++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) gone.push(s.endpoint);
      }
    })
  );
  if (gone.length) writePrivate(SUBS, subscriptions().filter((s) => !gone.includes(s.endpoint)));
  return { sent, dropped: gone.length };
}
