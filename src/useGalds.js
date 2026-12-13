import { useCallback, useEffect, useRef, useState } from "react";
import DINNERS from "./data/dinners.json";
import BREAKFASTS from "./data/breakfasts.json";
import SNACKS from "./data/snacks.json";
import PRODUCTS from "./data/products.json";
import { sanitizeState } from "./lib/state.js";

// App state is one document. With the Mac server reachable it is the source of truth
// (shared between phones); the browser keeps a copy in localStorage either way.
const BUNDLED = { dinners: DINNERS, breakfasts: BREAKFASTS, snacks: SNACKS, products: PRODUCTS };
const LOCAL_KEY = "galds:v2:state";

const readLocal = (data) => {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) return sanitizeState(JSON.parse(raw), data);
    // Migrate the v1 per-key storage from the first Vite version.
    const v1 = (k) => JSON.parse(localStorage.getItem(`galds:v1:${k}`) ?? "null");
    const cfg = v1("cfg");
    if (cfg) {
      return sanitizeState({ cfg, plan: v1("plan"), filters: { vegOnly: v1("vegOnly"), quickOnly: v1("quickOnly"), mealPrep: v1("mealPrep"), prepSize: v1("prepSize") } }, data);
    }
  } catch {}
  return sanitizeState(null, data);
};

const writeLocal = (state) => {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
  } catch {}
};

// The build this page runs (its hashed script), and a check whether the Mac now serves a newer one.
// Only for the built app: the dev server's /src/main.jsx never matches.
const BUILD_RE = /\/assets\/index-[\w-]+\.js/;
const BUILD = (() => {
  const s = typeof document !== "undefined" && [...document.scripts].find((x) => BUILD_RE.test(x.src));
  return s ? new URL(s.src).pathname : null;
})();
async function servedBuild() {
  const res = await fetch("/", { cache: "no-store" });
  return res.ok ? ((await res.text()).match(BUILD_RE)?.[0] ?? null) : null;
}
// Reload at most once per new build, so a page that keeps getting the old one can't loop.
function reloadFor(build) {
  try {
    if (sessionStorage.getItem("galds:reloadedFor") === build) return;
    sessionStorage.setItem("galds:reloadedFor", build);
  } catch {}
  window.location.reload();
}

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, json };
}

export function useGalds() {
  const [data, setData] = useState(BUNDLED);
  const [state, setState] = useState(() => readLocal(BUNDLED));
  const [server, setServer] = useState("checking"); // checking | online | offline
  const stateRef = useRef(state);
  const dataRef = useRef(data);
  const timer = useRef(null);
  const inFlight = useRef(false);
  const dirty = useRef(false);

  const adopt = useCallback((s) => {
    stateRef.current = s;
    setState(s);
    writeLocal(s);
  }, []);

  const push = useCallback(async () => {
    timer.current = null;
    if (inFlight.current) {
      dirty.current = true;
      return;
    }
    inFlight.current = true;
    dirty.current = false;
    try {
      const sent = stateRef.current;
      const { status, json } = await call("PUT", "/api/state", { rev: sent.rev, state: sent });
      if (status === 409 || !dirty.current) adopt(sanitizeState(json.state, dataRef.current));
      else stateRef.current = { ...stateRef.current, rev: json.state.rev };
      setServer("online");
    } catch {
      setServer("offline");
    } finally {
      inFlight.current = false;
      if (dirty.current) push();
    }
  }, [adopt]);

  const refresh = useCallback(async () => {
    if (timer.current || inFlight.current) return;
    try {
      const { json } = await call("GET", "/api/state");
      if (json.state.rev !== stateRef.current.rev) adopt(sanitizeState(json.state, dataRef.current));
      setServer("online");
    } catch {
      setServer("offline");
      return;
    }
    // A newer Galds on the Mac (after an update): load it, once nothing is waiting to be saved.
    if (!BUILD) return;
    const served = await servedBuild().catch(() => null);
    if (served && served !== BUILD && !timer.current && !inFlight.current) reloadFor(served);
  }, [adopt]);

  useEffect(() => {
    (async () => {
      try {
        const d = (await call("GET", "/api/data")).json;
        if (!d.dinners) throw new Error("no server");
        dataRef.current = d;
        setData(d);
        const srv = (await call("GET", "/api/state")).json.state;
        const local = stateRef.current;
        setServer("online");
        // First run against a fresh server: carry over what this browser already had.
        if (srv.rev === 0 && (local.plan || local.rev > 0)) {
          stateRef.current = { ...local, rev: 0 };
          push();
        } else adopt(sanitizeState(srv, d));
      } catch {
        setServer("offline");
      }
    })();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    const poll = setInterval(() => document.visibilityState === "visible" && refresh(), 20000);
    // While an email to tofu is in flight, look again every couple of seconds so "sending" becomes "sent".
    const mail = setInterval(() => {
      const s = stateRef.current;
      const sending = s.order?.status === "sending" || s.bridge?.order?.status === "sending";
      if (sending && document.visibilityState === "visible") refresh();
    }, 2000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(poll);
      clearInterval(mail);
    };
  }, [adopt, push, refresh]);

  // update(fn) applies a change locally right away and syncs it to the server shortly after.
  const update = useCallback(
    (fn) => {
      const next = fn(stateRef.current);
      adopt(next);
      if (server !== "offline") {
        clearTimeout(timer.current);
        timer.current = setTimeout(push, 400);
      }
    },
    [adopt, push, server]
  );

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      await push();
    }
    while (inFlight.current) await new Promise((r) => setTimeout(r, 50));
  }, [push]);

  // Server-side actions (approve, cancel, add recipe). Returns { ok, error }.
  const action = useCallback(
    async (path, body = {}) => {
      await flush();
      try {
        const { ok, status, json } = await call("POST", path, { rev: stateRef.current.rev, ...body });
        if (json.state) adopt(sanitizeState(json.state, dataRef.current));
        if (json.data) {
          dataRef.current = json.data;
          setData(json.data);
        }
        if (status === 409) return { ok: false, error: "Updated on another device — check and try again." };
        return ok ? { ok: true, result: json } : { ok: false, error: json.error || (json.errors || []).join("\n") };
      } catch {
        setServer("offline");
        return { ok: false, error: "Can't reach the Galds server on your Mac." };
      }
    },
    [adopt, flush]
  );

  return { data, state, update, action, server };
}
