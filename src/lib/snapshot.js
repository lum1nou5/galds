// Recipes are saved with each order, so editing the recipe library later (new preferences, swapped
// ingredients) only changes future weeks. The week being cooked keeps the recipes its groceries were bought for.

export const orderActive = (state) => !!state?.order && state.order.status !== "none" && state.order.weekOf === state.weekOf;

// The recipes used by a plan, as they are in `data` now.
export function snapshotRecipes(plan, data) {
  const pick = (lib, group) => [...new Set((plan?.[group] || []).map((b) => b.id))].map((id) => data[lib].find((r) => r.id === id)).filter(Boolean);
  return { dinners: pick("dinners", "blocks"), breakfasts: pick("breakfasts", "breakfasts"), snacks: pick("snacks", "snacks") };
}

// The recipe library as this week should see it: the order's saved recipes win over the current ones.
export function weekData(data, state) {
  return withRecipes(data, orderActive(state) ? state.order.recipes : null);
}

// Saved recipes ({ dinners, breakfasts, snacks }) layered over the library.
export function withRecipes(data, snap) {
  if (!snap || !data) return data;
  const merge = (lib) => {
    const saved = Array.isArray(snap[lib]) ? snap[lib] : [];
    const byId = new Map(saved.map((r) => [r.id, r]));
    const base = (data[lib] || []).map((r) => byId.get(r.id) || r);
    return [...base, ...saved.filter((r) => !base.some((b) => b.id === r.id))];
  };
  return { ...data, dinners: merge("dinners"), breakfasts: merge("breakfasts"), snacks: merge("snacks") };
}

// Weekly extras as they were when this week's order was sent (none for orders from before extras existed).
export function weekState(state) {
  if (!orderActive(state)) return state;
  const diet = state.settings?.diet || {};
  return { ...state, settings: { ...state.settings, diet: { ...diet, extras: state.order.extras || [] } } };
}
