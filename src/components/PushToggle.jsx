import { useEffect, useState } from "react";

// "Notifications on this phone": Web Push subscription for the Galds home-screen app.
const b64ToBytes = (b64) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

export default function PushToggle() {
  const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const standalone = typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone);
  const [state, setState] = useState("checking"); // checking | off | on | denied | busy
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    if (!supported) return setState("off");
    navigator.serviceWorker.getRegistration().then(async (reg) => {
      const sub = reg && (await reg.pushManager.getSubscription());
      setState(Notification.permission === "denied" ? "denied" : sub ? "on" : "off");
    });
  }, [supported]);

  const turnOn = async () => {
    setState("busy");
    setMsg(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const { publicKey } = await (await fetch("/api/push/key")).json();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
      const device = /iPhone/.test(navigator.userAgent) ? "iPhone" : /iPad/.test(navigator.userAgent) ? "iPad" : "browser";
      const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON(), device }) });
      if (!res.ok) throw new Error((await res.json()).error);
      await fetch("/api/push/test", { method: "POST" });
      setState("on");
      setMsg("Sent a test notification.");
    } catch (e) {
      setState("off");
      setMsg(`Couldn't turn them on: ${e.message}`);
    }
  };

  const turnOff = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && (await reg.pushManager.getSubscription());
    if (sub) {
      await fetch("/api/push/unsubscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    setState("off");
    setMsg(null);
  };

  let note;
  if (!supported) note = standalone ? "This phone doesn't support web notifications." : "Open Galds from its home-screen icon to turn these on.";
  else if (state === "denied") note = "Notifications are blocked for Galds. Allow them in iPhone Settings → Notifications → Galds.";
  else note = "When the Rimi cart is ready or couldn't be filled.";

  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <div className="note" style={{ color: "var(--ink)" }}>
        {note}
        {msg && <span style={{ display: "block", color: "var(--ink-2)", marginTop: 2 }}>{msg}</span>}
      </div>
      {supported && state !== "denied" && (
        <button className="pill sm tap hit" data-on={state === "on"} aria-pressed={state === "on"} disabled={state === "busy" || state === "checking"} onClick={state === "on" ? turnOff : turnOn}>
          {state === "on" ? "On" : state === "busy" ? "…" : "Off"}
        </button>
      )}
    </div>
  );
}
