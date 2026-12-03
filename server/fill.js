import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { ROOT } from "./data.js";
import { STATE_DIR, updateState, readState } from "./store.js";
import { failOrder } from "./core.js";
import { withSlot, slotView, slotOf } from "../src/lib/slots.js";
import { sendPush } from "./push.js";

// Starts the Rimi cart fill straight away when the phone sends an order, by running Claude Code
// headless with Claude in Chrome (`claude -p --chrome`) on cowork/fill-now.md. Uses the Claude Code
// login on this Mac (your Claude plan). If Claude Code isn't set up, nothing starts and the order
// waits for the scheduled "Galds: fill the Rimi cart" task as before.

const CLAUDE = process.env.CLAUDE_BIN || path.join(os.homedir(), ".local/bin/claude");
// Inside the project: macOS keeps background services out of the Desktop folder.
const GROCERIES = path.join(STATE_DIR, "groceries");
const LOG = path.join(STATE_DIR, "fill-now.log");
const ALLOWED = ["Bash(node scripts/galds.js:*)", "Read", "Write", "Edit", "Glob", "Grep", "mcp__claude-in-chrome"];

let running = null; // child process of the current run

export function fillNowReady() {
  if (!fs.existsSync(CLAUDE)) return { ok: false, reason: "Claude Code isn't installed on the Mac" };
  let out;
  try {
    out = execFileSync(CLAUDE, ["auth", "status"], { encoding: "utf8", timeout: 10000 });
  } catch (e) {
    out = e.stdout || ""; // exits non-zero when logged out, still printing the status
  }
  try {
    if (!JSON.parse(out).loggedIn) return { ok: false, reason: "Claude Code on the Mac isn't logged in" };
  } catch {
    return { ok: false, reason: "couldn't check the Claude Code login" };
  }
  return { ok: true };
}

const setRunner = (slot, patch) =>
  updateState((s) =>
    slotOf(slot) === "bridge" && !s.bridge ? s : withSlot(s, slot, (v) => (v.order?.status === "none" ? v : { ...v, order: { ...v.order, runner: { ...(v.order.runner || {}), ...patch } } }))
  );

// slot: which order to fill — the regular week ("main") or the food-from-tonight one ("bridge"). The CLI the run
// uses picks the order waiting to be filled on its own (src/lib/slots.js focusSlot).
export function startFillNow(slot = "main") {
  if (running) return { started: false, reason: "a cart fill is already running" };
  const ready = fillNowReady();
  if (!ready.ok) {
    setRunner(slot, { status: "unavailable", reason: ready.reason, at: new Date().toISOString() });
    return { started: false, reason: ready.reason };
  }
  fs.mkdirSync(GROCERIES, { recursive: true });
  const prompt = fs.readFileSync(path.join(ROOT, "cowork/fill-now.md"), "utf8");
  const out = fs.openSync(LOG, "w");
  const child = spawn(
    CLAUDE,
    ["-p", "--chrome", "--model", "opus", "--permission-mode", "dontAsk", "--add-dir", GROCERIES, "--allowedTools", ...ALLOWED, "--", prompt],
    { cwd: ROOT, stdio: ["ignore", out, out], env: { ...process.env, GALDS_NOTIFY: "1", PATH: `${path.dirname(process.execPath)}:${process.env.PATH || "/usr/bin:/bin"}` } }
  );
  running = child;
  setRunner(slot, { status: "running", pid: child.pid, at: new Date().toISOString(), reason: null });

  child.on("exit", (code) => {
    running = null;
    fs.closeSync(out);
    const tail = (() => {
      try {
        return fs.readFileSync(LOG, "utf8").trim().split("\n").slice(-3).join(" ").slice(-300);
      } catch {
        return "";
      }
    })();
    const st = readState();
    if (slotOf(slot) === "bridge" && !st.bridge) return;
    const s = slotView(st, slot);
    if (s.order.status === "approved") {
      // Never got going (e.g. Chrome not connected): leave the order for the scheduled task.
      const reason = /NO_CHROME/.test(tail) ? "Chrome isn't connected to Claude Code on the Mac" : `the run ended early${code ? ` (code ${code})` : ""}`;
      setRunner(slot, { status: "unavailable", reason, endedAt: new Date().toISOString() });
      sendPush({ body: `Couldn't start the Rimi cart fill right away (${reason}). The next scheduled run will do it.` });
    } else if (s.order.status === "filling") {
      updateState((x) => withSlot(x, slot, (v) => failOrder(v, "The cart fill stopped before finishing. Tap Send again to retry.")));
      sendPush({ body: "The Rimi cart fill stopped halfway — tap Send again in Galds to retry." });
    } else {
      setRunner(slot, { status: "done", endedAt: new Date().toISOString() });
    }
  });
  child.on("error", (e) => {
    running = null;
    setRunner(slot, { status: "unavailable", reason: `couldn't start Claude Code (${e.code || e.message})` });
  });
  return { started: true };
}

// Connection check, run the same way as a real fill: can a headless run reach Chrome? Resolves to "OK" or a reason.
export function checkFillNow() {
  const ready = fillNowReady();
  if (!ready.ok) return Promise.resolve(ready.reason);
  return new Promise((resolve) => {
    let out = "";
    const child = spawn(
      CLAUDE,
      ["-p", "--chrome", "--model", "sonnet", "--permission-mode", "dontAsk", "--allowedTools", "mcp__claude-in-chrome", "--",
        'Call the Claude in Chrome tool tabs_context_mcp once. If it works (even with no tabs), reply exactly "OK". If the Chrome tools are missing or fail, reply exactly "NO_CHROME".'],
      { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PATH: `${path.dirname(process.execPath)}:${process.env.PATH || "/usr/bin:/bin"}` } }
    );
    const timer = setTimeout(() => child.kill(), 120000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("exit", () => (clearTimeout(timer), resolve(/\bOK\b/.test(out) ? "OK" : out.trim().slice(-200) || "no answer")));
    child.on("error", (e) => (clearTimeout(timer), resolve(e.message)));
  });
}
