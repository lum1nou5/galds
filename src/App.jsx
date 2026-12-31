import { useEffect, useMemo, useRef, useState } from "react";
import { useGalds } from "./useGalds.js";
import { planWeek, swapInPlan, planIsStale } from "./lib/planner.js";
import { shoppingRows } from "./lib/shopping.js";
import { todayIso, fmtWeekday, addDays } from "./lib/week.js";
import { defaultCfg } from "./lib/state.js";
import { weekData, weekState, withRecipes, orderActive } from "./lib/snapshot.js";
import { applyTweaks, setTweak, resetTweak, alternativesFor, addIngredient, updateAdded, removeAdded } from "./lib/tweaks.js";
import { weekFor, dayOf, madeInstead, updateWeekPlan, setMade, mealsOn, recipeIn, beginNextWeek } from "./lib/cooking.js";
import TodayCard from "./components/TodayCard.jsx";
import FridgeCard from "./components/FridgeCard.jsx";
import { leftoverNames } from "./lib/fridge.js";
import WeekCard from "./components/WeekCard.jsx";
import MealCard from "./components/MealCard.jsx";
import RimiList from "./components/RimiList.jsx";
import Settings from "./components/Settings.jsx";
import AddRecipe from "./components/AddRecipe.jsx";
import FoodFromTonight from "./components/FoodFromTonight.jsx";
import { screenMode, cookingLead, weekSwitchTabs } from "./lib/home.js";
import { Accordion } from "./ui.jsx";
import { slotView, withSlot } from "./lib/slots.js";
import { coversToday, replanFromToday } from "./lib/bridge.js";
import { buildFridge, reservedThisWeek } from "./lib/fridge.js";

const LIB = { blocks: "dinners", breakfasts: "breakfasts", snacks: "snacks" };
const TITLE = { blocks: "Dinners", breakfasts: "Breakfasts", snacks: "Commute snacks" };

export default function App() {
  const { data: rawLibrary, state, update, action, server } = useGalds();
  // Recipes with your own changes (− / + and swaps) applied.
  const library = useMemo(() => applyTweaks(rawLibrary, state.tweaks), [rawLibrary, state.tweaks]);
  // This week's recipes as they were when its order was sent (later recipe edits apply from next week).
  const data = useMemo(() => weekData(library, state), [library, state]);
  // Recipes can be adjusted until a week's order is sent; after that the order's own copy is shown (per week, in renderGroup).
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

  // While a week's order is active, the pantry already includes what it bought,
  // so the list is worked out from the pantry as it was before the order.
  const rowsFor = (view, data) => {
    if (!view?.plan) return null;
    const { order } = view;
    const active = order.status !== "none" && order.weekOf === view.weekOf && order.pantryBefore;
    const week = weekState(view);
    return shoppingRows({ plan: view.plan, cfg: view.cfg, data, state: active ? { ...week, pantry: order.pantryBefore } : week, today: todayIso() });
  };
  const rows = useMemo(() => rowsFor(state, data), [state, data]);

  // A "food from tonight" order (state.bridge) runs alongside the regular week: same logic on a view of it.
  const bridgeView = useMemo(() => (state.bridge ? slotView(state, "bridge") : null), [state]);
  const bridgeData = useMemo(() => (bridgeView ? weekData(library, bridgeView) : null), [library, bridgeView]);
  const bridgeRows = useMemo(() => (bridgeView ? rowsFor(bridgeView, bridgeData) : null), [bridgeView, bridgeData]);
  const updFor = (slot) => (slot === "bridge" ? (fn) => update((s) => (s.bridge ? withSlot(s, "bridge", fn) : s)) : update);
  const slotData = (slot) => (slot === "bridge" ? bridgeData : data);

  const ctx = (s, d = data) => ({ filters: s.filters, data: d, ratings: s.ratings, history: s.history, diet: s.settings.diet, leftovers: leftoverNames(s.fridge, todayIso()) });
  const planAgain = () => update((s) => ({ ...s, plan: planWeek({ ...ctx(s), cfg: s.cfg, locks: s.locks }) }));
  // Recipes each meal slot has already shown while swapping (this session), so Swap doesn't bounce between favourites.
  const shown = useRef(new Map());
  const swap = (group, idx, slot = "main") =>
    updFor(slot)((s) => {
      const locks = { ...s.locks };
      const entry = s.plan[group][idx];
      if (group === "blocks") entry.days.forEach((d) => delete locks[d]);
      const key = `${slot}|${s.weekOf}|${group}|${entry.days.join()}`;
      const seen = shown.current.get(key) || new Set();
      seen.add(entry.id);
      const plan = swapInPlan({ ...ctx(s, slotData(slot)), plan: s.plan, group, idx, skip: [...seen], cfg: s.cfg });
      const pick = plan[group][idx].id;
      // Everything has been shown once: start the round again.
      shown.current.set(key, seen.has(pick) ? new Set([entry.id]) : seen.add(pick));
      return { ...s, locks, plan };
    });
  // The week being cooked: today's meals, "made" marks, and (once next week is planned) its own tab.
  const today = todayIso();
  const current = weekFor(state, today);
  const cookingData = useMemo(() => (state.cooking ? withRecipes(library, state.cooking.recipes) : library), [library, state.cooking]);
  const currentData = current?.key === "cooking" ? cookingData : current?.key === "bridge" ? bridgeData : data;
  const [tab, setTab] = useState(state.bridge ? "bridge" : "this");
  // Tabs: the bridging order and the regular week, or the week being cooked and the next one.
  // A cooking week whose next week is not planned yet still gets the switch, so Thursday can start next week.
  const tabs = weekSwitchTabs(state, today);
  const shownTab = tabs?.some(([k]) => k === tab) ? tab : tabs ? tabs[0][0] : "next";
  const mode = screenMode(state, today, tabs ? shownTab : "next");
  const quiet = mode === "sent" || (mode === "cooking" && shownTab !== "this");
  // Cooking the week that's on screen: today leads, the order is one tap down.
  const cookingNow = !!current && cookingLead(mode, { tabs: !!tabs, shownTab });
  const openWeekTab = (k) => {
    if (k === "next" && current?.key === "main") {
      update((s) => {
        const moved = beginNextWeek(s, library, today);
        if (moved === s) return s;
        return { ...moved, calendarSyncedAt: null, cfg: defaultCfg(s.settings.household), plan: null, locks: {}, have: {}, pickupDate: null, range: null };
      });
    }
    setTab(k);
  };
  const orderHere = cookingNow && rows && state.order?.weekOf === current?.weekOf;
  const cookJob = (() => {
    if (!cookingNow || !current) return null;
    const day = dayOf(current.weekOf, today);
    if (!day) return null;
    const meals = mealsOn(current, day);
    const done = state.made?.[today] || {};
    const next = meals.find((m) => !done[m.meal]);
    const openOrder = () => document.getElementById("galds-order")?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (!next) return { done: true, onOrder: openOrder };
    const r = recipeIn(current.key === "cooking" ? currentData : data, next.group, next.entry.id);
    const label = { breakfast: "Breakfast", snack: "Snack", dinner: "Dinner" }[next.meal];
    return { done: false, label, name: r?.name || "", onMark: () => markMade(next.meal, next.entry.id), onOrder: openOrder };
  })();
  const needsBridge = !state.bridge && !coversToday(state, today);
  // This week's food-from-tonight order planned again from tonight, around what's in the fridge.
  const replanBridge = (s) => withSlot(s, "bridge", (v) => replanFromToday(v, bridgeData, { today, leftovers: leftoverNames(v.fridge, today) }));
  const saveFridgeForWeek = (items, unmatched, replan) =>
    update((s) => {
      let next = { ...s, fridge: buildFridge({ items, unmatched, today }) };
      if (replan && next.bridge) next = replanBridge(next);
      // Next week's list only gets what this week's (new) meals won't use.
      return { ...next, fridge: buildFridge({ items, unmatched, reserved: reservedThisWeek(next, library, today), today }) };
    });
  const markMade = (meal, id) => update((s) => ({ ...s, made: setMade(s.made, today, meal, id) }));
  useEffect(() => {
    let timer;
    const onScroll = () => {
      document.documentElement.dataset.scrolled = window.scrollY > 8 ? "true" : "false";
      document.documentElement.dataset.scrolling = "true";
      clearTimeout(timer);
      timer = setTimeout(() => {
        document.documentElement.dataset.scrolling = "false";
      }, 180);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  const madeOther = (meal, group, id) =>
    update((s) => {
      const week = weekFor(s, today);
      if (!week) return s;
      const day = dayOf(week.weekOf, today);
      const madeDays = Object.keys(s.made).filter((d) => s.made[d][meal]).map((d) => dayOf(week.weekOf, d)).filter(Boolean);
      let next = updateWeekPlan(s, week.weekOf, (plan) => madeInstead(plan, group, day, id, madeDays), week.key);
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

  const isLocked = (b, view = state) => b.days.some((d) => view.locks[d] === b.id);
  const toggleLock = (b, slot = "main") =>
    updFor(slot)((s) => {
      const locks = { ...s.locks };
      const on = b.days.some((d) => locks[d] === b.id);
      b.days.forEach((d) => (on ? delete locks[d] : (locks[d] = b.id)));
      return { ...s, locks };
    });
  const rate = (group, idx, id, value, slot = "main") => {
    update((s) => {
      const ratings = { ...s.ratings };
      if (value) ratings[id] = value;
      else delete ratings[id];
      return { ...s, ratings };
    });
    if (value === "never") swap(group, idx, slot);
  };

  // week: a read-only cooking week; slot: "bridge" for the food-from-tonight order.
  const renderGroup = (group, week = null, slot = "main") => {
    const view = slot === "bridge" ? bridgeView : state;
    const plan = week ? week.plan : view.plan;
    const cfg = week ? week.cfg : view.cfg;
    const data = week ? cookingData : slotData(slot);
    const canTweak = !orderActive(view);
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
              key={`${week ? "c" : slot}-${group}-${idx}`}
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
              locked={!week && group === "blocks" && isLocked(entry, view)}
              onSwap={() => swap(group, idx, slot)}
              onLock={() => toggleLock(entry, slot)}
              onRate={(v) => rate(group, idx, entry.id, v, slot)}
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
        </header>

        {tabs && (
          <div className="seg" role="tablist" aria-label="Week">
            {tabs.map(([k, label]) => (
              <button key={k} role="tab" className="tap" aria-selected={shownTab === k} onClick={() => openWeekTab(k)}>{label}</button>
            ))}
          </div>
        )}

        {needsBridge && shownTab !== "bridge" && (
          <div style={{ marginTop: 4 }}>
            <FoodFromTonight compact state={state} data={library} action={action} server={server} />
          </div>
        )}

        {current && (!tabs || shownTab === "this" || shownTab === "bridge" || (shownTab === "next" && current.key === "main")) && (
          <TodayCard week={current} data={currentData} made={state.made} date={today} onMade={markMade} onInstead={madeOther} />
        )}

        {shownTab === "bridge" && bridgeView ? (
          <>
            {bridgeRows && <FridgeCard week state={state} library={library} rows={bridgeRows} update={update} server={server} onSaveWeek={saveFridgeForWeek} />}
            {renderGroup("blocks", null, "bridge")}
            {renderGroup("breakfasts", null, "bridge")}
            {renderGroup("snacks", null, "bridge")}
            {bridgeRows && <RimiList slot="bridge" state={bridgeView} rows={bridgeRows} data={library} update={updFor("bridge")} action={action} server={server} />}
            <BridgeHeader bridge={state.bridge} action={action} server={server} onReplan={() => update((s) => (s.bridge ? replanBridge(s) : s))} />
          </>
        ) : cookingNow ? (
          <>
            <Accordion title="Rest of the week">
              {renderGroup("blocks", current?.key === "cooking" ? current : null)}
              {renderGroup("breakfasts", current?.key === "cooking" ? current : null)}
              {renderGroup("snacks", current?.key === "cooking" ? current : null)}
            </Accordion>
            {orderHere && (
              <RimiList folded cookJob={cookJob} slot="main" state={state} rows={rows} data={library} update={update} action={action} server={server} />
            )}
          </>
        ) : quiet ? (
          <>
            {plan && rows && <RimiList slot="main" state={state} rows={rows} data={library} update={update} action={action} server={server} />}
            <Accordion title="Week">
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
              <WeekCard state={state} data={library} update={update} onPlan={planAgain} stale={stale} action={action} server={server} />
              {renderGroup("blocks")}
              {renderGroup("breakfasts")}
              {renderGroup("snacks")}
            </Accordion>
          </>
        ) : (
          <>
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
            <WeekCard state={state} data={library} update={update} onPlan={planAgain} stale={stale} action={action} server={server} />
            {plan && (
              <Accordion title="Meals">
                {renderGroup("blocks")}
                {renderGroup("breakfasts")}
                {renderGroup("snacks")}
              </Accordion>
            )}
            {plan && rows && <RimiList slot="main" state={state} rows={rows} data={library} update={update} action={action} server={server} />}
          </>
        )}
        {cookingNow && !orderHere && cookJob && (
          <div className="glass-bar">
            <div className="info">
              {cookJob.done ? <><b>Today's done</b>Nothing left to cook</> : <><b>{cookJob.label}</b>{cookJob.name}</>}
            </div>
            {cookJob.done ? (
              <button className="btn tap" onClick={cookJob.onOrder}>Order</button>
            ) : (
              <button className="btn tap" onClick={cookJob.onMark}>Mark made</button>
            )}
          </div>
        )}
        <div style={{ display: "grid", gap: 10, marginTop: 26 }}>
          <AddRecipe data={rawLibrary} action={action} server={server} />
          <Settings state={state} data={library} update={update} action={action} server={server} />
        </div>
      </main>
    </div>
  );
}

// Header of the food-from-tonight order: the days it covers, its pickup, plan again / remove while not sent.
function BridgeHeader({ bridge, action, server, onReplan }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const sent = !["none", "error"].includes(bridge.order?.status);
  const run = async (path, body) => {
    setBusy(true);
    setError(null);
    const res = await action(path, body);
    if (!res.ok) setError(res.error);
    setBusy(false);
  };
  const day = (iso) => (iso === todayIso() ? "today" : iso === addDays(todayIso(), 1) ? "tomorrow" : fmtWeekday(iso));
  return (
    <section className="card card-pad" style={{ display: "grid", gap: 8, marginBottom: 18 }}>
      <div className="label">Food from tonight</div>
      <div className="h-sub">{fmtWeekday(bridge.range.from)} – {fmtWeekday(bridge.range.to)}</div>
      <div className="note">
        Pickup {day(bridge.pickupDate)}{bridge.pickup?.from ? ` from ${bridge.pickup.from}` : ""}
        {bridge.tonight === false ? " · tonight's dinner from what's at home" : ""}
        {bridge.emergency ? " · with emergency basics" : ""}. Spare packs count towards next week's order.
      </div>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <button className="text-btn tap" disabled={busy} onClick={onReplan}>Plan again from tonight</button>
        {!sent && <button className="text-btn tap" disabled={busy || server !== "online"} onClick={() => run("/api/bridge/clear")}>Remove</button>}
      </div>
      {sent && <div className="note">Already sent: if the meals change, the list below offers Send again with the new items.</div>}
      {error && <div className="note" style={{ color: "var(--danger)" }}>{error}</div>}
    </section>
  );
}
