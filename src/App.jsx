import { useMemo, useState } from "react";
import { useGalds } from "./useGalds.js";
import { planWeek, swapInPlan, planIsStale } from "./lib/planner.js";
import { shoppingRows } from "./lib/shopping.js";
import { todayIso, fmtDay } from "./lib/week.js";
import { weekData, weekState, withRecipes, orderActive } from "./lib/snapshot.js";
import { applyTweaks, setTweak, resetTweak, alternativesFor, addIngredient, updateAdded, removeAdded } from "./lib/tweaks.js";
import { weekFor, dayOf, madeInstead, updateWeekPlan, setMade } from "./lib/cooking.js";
import TodayCard from "./components/TodayCard.jsx";
import FridgeCard from "./components/FridgeCard.jsx";
import { leftoverNames } from "./lib/fridge.js";
import WeekCard from "./components/WeekCard.jsx";
import MealCard from "./components/MealCard.jsx";
import RimiList from "./components/RimiList.jsx";
import Settings from "./components/Settings.jsx";
import AddRecipe from "./components/AddRecipe.jsx";

const LIB = { blocks: "dinners", breakfasts: "breakfasts", snacks: "snacks" };
const TITLE = { blocks: "Dinners", breakfasts: "Breakfasts", snacks: "Commute snacks" };

export default function App() {
  const { data: rawLibrary, state, update, action, server } = useGalds();
  // Recipes with your own changes (− / + and swaps) applied.
  const library = useMemo(() => applyTweaks(rawLibrary, state.tweaks), [rawLibrary, state.tweaks]);
  // This week's recipes as they were when its order was sent (later recipe edits apply from next week).
  const data = useMemo(() => weekData(library, state), [library, state]);
  // Recipes can be adjusted until the week's order is sent; after that the order's own copy is shown.
  const canTweak = !orderActive(state);
  const tweakIng = (recipe, orig, patch) => update((s) => ({ ...s, tweaks: setTweak(s.tweaks, recipe, orig, patch) }));
  const resetIng = (recipe, orig) => update((s) => ({ ...s, tweaks: resetTweak(s.tweaks, recipe, orig) }));
  const addIng = (recipe, ing) => update((s) => ({ ...s, tweaks: addIngredient(s.tweaks, recipe, ing) }));
  const updateAddedIng = (recipe, idx, patch) => update((s) => ({ ...s, tweaks: updateAdded(s.tweaks, recipe, idx, patch) }));
  const removeAddedIng = (recipe, idx) => update((s) => ({ ...s, tweaks: removeAdded(s.tweaks, recipe, idx) }));
  // Every ingredient name in the library, for the "+ add ingredient" suggestions (name → unit, category).
  const knownIngredients = useMemo(() => {
    const m = new Map();
    ["dinners", "breakfasts", "snacks"].forEach((lib) => (rawLibrary[lib] || []).forEach((r) => r.ingredients.forEach((i) => m.set(i.n.toLowerCase(), { n: i.n, u: i.u, c: i.c }))));
    return m;
  }, [rawLibrary]);
  const weekDataNow = data;
  const { plan, cfg } = state;
  const stale = planIsStale(plan, cfg);

  // While this week's order is active, the pantry already includes what it bought,
  // so the list is worked out from the pantry as it was before the order.
  const rows = useMemo(() => {
    if (!plan) return null;
    const { order } = state;
    const active = order.status !== "none" && order.weekOf === state.weekOf && order.pantryBefore;
    const week = weekState(state);
    return shoppingRows({ plan, cfg, data, state: active ? { ...week, pantry: order.pantryBefore } : week, today: todayIso() });
  }, [plan, cfg, data, state]);

  const ctx = (s) => ({ filters: s.filters, data, ratings: s.ratings, history: s.history, diet: s.settings.diet, leftovers: leftoverNames(s.fridge, todayIso()) });
  const planAgain = () => update((s) => ({ ...s, plan: planWeek({ ...ctx(s), cfg: s.cfg, locks: s.locks }) }));
  const swap = (group, idx) =>
    update((s) => {
      const locks = { ...s.locks };
      if (group === "blocks") s.plan.blocks[idx].days.forEach((d) => delete locks[d]);
      return { ...s, locks, plan: swapInPlan({ ...ctx(s), plan: s.plan, group, idx }) };
    });
  // The week being cooked: today's meals, "made" marks, and (once next week is planned) its own tab.
  const today = todayIso();
  const current = weekFor(state, today);
  const cookingData = useMemo(() => (state.cooking ? withRecipes(library, state.cooking.recipes) : library), [library, state.cooking]);
  const currentData = current?.key === "cooking" ? cookingData : data;
  const [tab, setTab] = useState("this");
  const showTabs = current?.key === "cooking";
  const markMade = (meal, id) => update((s) => ({ ...s, made: setMade(s.made, today, meal, id) }));
  const madeOther = (meal, group, id) =>
    update((s) => {
      const week = weekFor(s, today);
      if (!week) return s;
      const day = dayOf(week.weekOf, today);
      const madeDays = Object.keys(s.made).filter((d) => s.made[d][meal]).map((d) => dayOf(week.weekOf, d)).filter(Boolean);
      let next = updateWeekPlan(s, week.weekOf, (plan) => madeInstead(plan, group, day, id, madeDays));
      // Locks follow the dinners they were set on.
      if (week.key === "main" && group === "blocks") {
        const locks = {};
        Object.keys(next.locks).forEach((d) => {
          const owner = next.plan.blocks.find((b) => b.days.includes(d));
          if (owner) locks[d] = owner.id;
        });
        next = { ...next, locks };
      }
      return { ...next, made: setMade(next.made, today, meal, id) };
    });

  const isLocked = (b) => b.days.some((d) => state.locks[d] === b.id);
  const toggleLock = (b) =>
    update((s) => {
      const locks = { ...s.locks };
      const on = b.days.some((d) => locks[d] === b.id);
      b.days.forEach((d) => (on ? delete locks[d] : (locks[d] = b.id)));
      return { ...s, locks };
    });
  const rate = (group, idx, id, value) => {
    update((s) => {
      const ratings = { ...s.ratings };
      if (value) ratings[id] = value;
      else delete ratings[id];
      return { ...s, ratings };
    });
    if (value === "never") swap(group, idx);
  };

  const renderGroup = (group, week = null) => {
    const plan = week ? week.plan : state.plan;
    const cfg = week ? week.cfg : state.cfg;
    const data = week ? cookingData : weekDataNow;
    if (!plan || !plan[group]?.length) return null;
    return (
      <section>
        <div className="section-head">
          <span className="label">{TITLE[group]}</span>
          <span className="label tnum" style={{ color: "var(--ink-3)" }}>{plan[group].length}</span>
        </div>
        {plan[group].map((entry, idx) => {
          const recipe = data[LIB[group]].find((r) => r.id === entry.id);
          if (!recipe) return null;
          return (
            <MealCard
              key={`${week ? "c" : "m"}-${group}-${idx}`}
              group={group}
              entry={entry}
              recipe={recipe}
              cfg={cfg}
              products={data.products}
              rating={state.ratings[entry.id]}
              base={!week && canTweak ? rawLibrary[LIB[group]].find((x) => x.id === entry.id) : null}
              tweaks={!week && canTweak ? state.tweaks[entry.id] : null}
              editable={!week && canTweak}
              diet={state.settings.diet}
              alternativesFor={(ing) => alternativesFor(ing, rawLibrary, state.settings.diet, { shared: group !== "snacks" })}
              onTweak={(orig, patch) => tweakIng(rawLibrary[LIB[group]].find((x) => x.id === entry.id), orig, patch)}
              onReset={(orig) => resetIng(rawLibrary[LIB[group]].find((x) => x.id === entry.id), orig)}
              onAdd={(ing) => addIng(rawLibrary[LIB[group]].find((x) => x.id === entry.id), ing)}
              onUpdateAdded={(idx, patch) => updateAddedIng(rawLibrary[LIB[group]].find((x) => x.id === entry.id), idx, patch)}
              onRemoveAdded={(idx) => removeAddedIng(rawLibrary[LIB[group]].find((x) => x.id === entry.id), idx)}
              knownIngredients={knownIngredients}
              readOnly={!!week}
              locked={!week && group === "blocks" && isLocked(entry)}
              onSwap={() => swap(group, idx)}
              onLock={() => toggleLock(entry)}
              onRate={(v) => rate(group, idx, entry.id, v)}
            />
          );
        })}
      </section>
    );
  };

  return (
    <div className="app">
      <datalist id="galds-ingredients">{[...knownIngredients.values()].map((i) => <option key={i.n} value={i.n} />)}</datalist>
      <main className="page">
        <header>
          <div className="masthead">
            <h1 className="title">Galds</h1>
            <span className="status-pill" data-state={server}>
              <span className="status-dot" />
              {server === "online" ? "Synced" : server === "offline" ? "Offline" : "Connecting"}
            </span>
          </div>
          <p className="subtitle">Your week from the calendars, meals to match, and one Rimi order.</p>
        </header>

        {showTabs && (
          <div className="seg" role="tablist" aria-label="Week">
            <button role="tab" className="tap" aria-selected={tab === "this"} onClick={() => setTab("this")}>This week</button>
            <button role="tab" className="tap" aria-selected={tab === "next"} onClick={() => setTab("next")}>Next week · {fmtDay(state.weekOf)}</button>
          </div>
        )}

        {current && (!showTabs || tab === "this") && (
          <TodayCard week={current} data={currentData} made={state.made} date={today} onMade={markMade} onInstead={madeOther} />
        )}

        {showTabs && tab === "this" ? (
          <>
            {renderGroup("blocks", current)}
            {renderGroup("breakfasts", current)}
            {renderGroup("snacks", current)}
          </>
        ) : (
          <>
            <WeekCard state={state} data={library} update={update} onPlan={planAgain} stale={stale} />
            {renderGroup("blocks")}
            {renderGroup("breakfasts")}
            {renderGroup("snacks")}
            {plan && rows && (
              <FridgeCard
                state={state}
                library={library}
                rows={rows}
                update={update}
                server={server}
                onPlanAround={planAgain}
                canReplan={!(state.order.weekOf === state.weekOf && state.order.status !== "none")}
              />
            )}
            {plan && rows && <RimiList state={state} rows={rows} update={update} action={action} server={server} />}
          </>
        )}
        <div style={{ display: "grid", gap: 10, marginTop: 26 }}>
          <AddRecipe data={rawLibrary} action={action} server={server} />
          <Settings state={state} data={library} update={update} />
        </div>
      </main>
    </div>
  );
}
