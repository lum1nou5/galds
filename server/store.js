import fs from "node:fs";
import path from "node:path";
import { ROOT, loadData, writeAtomic } from "./data.js";
import { sanitizeState } from "../src/lib/state.js";

// State lives in one JSON file, read and written on every request, so the server and
// the Cowork CLI can both change it safely without sharing memory.
export const STATE_DIR = process.env.GALDS_STATE_DIR || path.join(ROOT, "state");
const FILE = path.join(STATE_DIR, "galds.json");

export function readState(data = loadData()) {
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {}
  return sanitizeState(raw, data);
}

export function writeState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const next = { ...state, rev: (state.rev || 0) + 1 };
  writeAtomic(FILE, JSON.stringify(next, null, 2));
  return next;
}

export function updateState(fn) {
  const data = loadData();
  const state = readState(data);
  const out = fn(state, data);
  return writeState(out || state);
}
