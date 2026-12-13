import { emergencyExtras } from "./bridge.js";

// Two orders can be open at once: the regular week (the top-level fields of the state) and a bridging
// "food from tonight" order (state.bridge, src/lib/bridge.js). Both have the same per-order fields, so all the
// order logic (planner, shopping list, approve, fill, booking) runs on a "view": the whole state with the
// bridge's fields in place of the regular ones. withSlot() runs a change on a view and puts it back.
export const SLOT_KEYS = ["weekOf", "cfg", "plan", "have", "locks", "pickup", "pickupDate", "range", "order", "calendarSyncedAt"];
export const slotOf = (x) => (x === "bridge" ? "bridge" : "main");

export function slotView(state, slot = "main") {
  if (slotOf(slot) === "main") return state;
  const b = state.bridge;
  if (!b) throw new Error("There's no food-from-tonight order");
  // The week being cooked counts everything a fridge check saw (next week's list only gets what's left over).
  const fridge = state.fridge && { ...state.fridge, items: state.fridge.items.map((i) => ({ ...i, q: i.seen ?? i.q })) };
  const view = { ...state, cooking: null, carry: null, fridge };
  for (const k of SLOT_KEYS) view[k] = b[k] ?? null;
  view.have = b.have || {};
  view.locks = b.locks || {};
  // The bridge's emergency basics travel as weekly extras, so the list, the order and the pantry all see them.
  const diet = state.settings.diet || {};
  view.settings = { ...state.settings, diet: { ...diet, extras: [...(diet.extras || []), ...emergencyExtras(state.settings, b)] } };
  return view;
}

// Puts a changed view back: per-order fields into state.bridge, shared ones (pantry, history, booked, ratings…)
// into the state. Settings, the cooking week, carried-over leftovers and the fridge check always stay the state's own.
export function slotMerge(state, slot, view) {
  if (slotOf(slot) === "main") return view;
  const bridge = { ...state.bridge };
  for (const k of SLOT_KEYS) bridge[k] = view[k];
  const out = { ...view, bridge, settings: state.settings, cooking: state.cooking, carry: state.carry, fridge: state.fridge };
  for (const k of SLOT_KEYS) out[k] = state[k];
  return out;
}

export const withSlot = (state, slot, fn) => slotMerge(state, slot, fn(slotView(state, slot)));

// Which order the cart tasks should work on: one waiting to be filled first (the bridge's pickup is sooner),
// then one waiting to be paid and booked.
export function focusSlot(state) {
  const b = state.bridge?.order?.status;
  const m = state.order?.status;
  if (["approved", "filling"].includes(b)) return "bridge";
  if (["approved", "filling"].includes(m)) return "main";
  if (["filled", "sending", "sent", "manual", "error"].includes(b)) return "bridge";
  return "main";
}

// The day an order is picked up: its own (bridge), else the Sunday before its week.
export const pickupDayOf = (view) => view.pickupDate || (view.weekOf ? new Date(Date.parse(`${view.weekOf}T12:00:00Z`) - 864e5).toISOString().slice(0, 10) : null);
