import { dayOf, weekFor } from "./cooking.js";
import { addDays, fmtDay, fmtWeekday } from "./week.js";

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

// True when the screen should lead with today's meal. The next-week tab stays the list / planner.
export function cookingLead(mode, { tabs = false, shownTab = "next" } = {}) {
  return mode === "cooking" && (!tabs || shownTab === "this");
}

// This week / Next week, including a cooking week whose next week is not planned yet.
export function weekSwitchTabs(state, today) {
  if (state?.bridge) {
    const next = state.weekOf > state.bridge.weekOf ? `Next week · ${fmtDay(state.weekOf)}` : `Week of ${fmtDay(state.weekOf)}`;
    return [
      ["bridge", `This week · ${fmtWeekday(state.bridge.range.from).slice(0, 3)}–${fmtWeekday(state.bridge.range.to).slice(0, 3)}`],
      ["next", next],
    ];
  }
  const current = weekFor(state, today);
  if (current?.key === "cooking") return [["this", "This week"], ["next", `Next week · ${fmtDay(state.weekOf)}`]];
  if (current?.key === "main" && orderIsSent(state?.order, state?.weekOf) && dayOf(state.weekOf, today))
    return [["this", "This week"], ["next", `Next week · ${fmtDay(addDays(state.weekOf, 7))}`]];
  return null;
}

// Tabs override the week being looked at. "this" is the week being cooked; "bridge" is food from tonight.
export function screenMode(state, today, tab) {
  if (tab === "bridge") return "bridge";
  if (tab === "this") return "cooking";
  return homeMode({ ...state, bridge: null }, today);
}
