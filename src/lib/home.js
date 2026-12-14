import { dayOf } from "./cooking.js";

// What the home screen should lead with. A sent order for a week you're already in is cooking;
// a sent order for a week that hasn't started is the pickup; otherwise you're still planning.
const SENT = new Set(["approved", "sending", "filling", "filled", "sent", "manual", "placed"]);

export const orderIsSent = (order, weekOf) => !!(order && order.weekOf === weekOf && SENT.has(order.status));

export function homeMode(state, today) {
  if (state?.bridge) return "bridge";
  if (!orderIsSent(state?.order, state?.weekOf)) return "planning";
  if (dayOf(state.weekOf, today)) return "cooking";
  return "sent";
}

// True when the screen should lead with today's meal. The next-week tab of a split week stays the list.
export function cookingLead(mode, { tabs = false, shownTab = "next", currentKey = "main" } = {}) {
  return mode === "cooking" && (!tabs || shownTab === "this" || currentKey !== "cooking");
}

// Tabs override the week being looked at. "this" is the week being cooked; "bridge" is food from tonight.
export function screenMode(state, today, tab) {
  if (tab === "bridge") return "bridge";
  if (tab === "this") return "cooking";
  return homeMode({ ...state, bridge: null }, today);
}
