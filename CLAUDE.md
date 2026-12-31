# Galds — weekly meal planner

Plans breakfasts, commute snacks and dinners from the household's calendars and fills one Rimi Drive order through Cowork. Vite + React app served by a small Node server on the Mac; the phones use it over Tailscale. See SETUP.md for how it's deployed and how the Sunday flow works.

```
npm start            # Galds server: built app + API on 127.0.0.1:5174
npm run dev          # Vite dev server on :5173 (proxies /api to npm start)
npm test             # planner, roster rules, list format (node --test)
npm run check-data   # recipe/product data rules; also runs before `npm run build`
npm run galds -- status|week|calendar|sync|bridge|export|filling|result|fail|booked|in-calendar|receipts   # CLI used by the Cowork tasks (--slot main|bridge)
```

## Hard rules

1. **No fish or seafood in any recipe** (shellfish allergy in the household). This includes hidden sources: anchovies (many Caesar dressings, Worcestershire sauce), fish sauce, dashi/bonito, shrimp paste, roe, surimi. `src/lib/validate.js` scans for common terms in English and Latvian and the server refuses recipes that fail it, but it is a safety net, not a guarantee — check every new ingredient yourself.
2. **Recipe quantities are per 2 servings** (per day) — dinners, breakfasts and snacks alike. The app scales by `people / 2` for each day, so never pre-scale quantities in the data.
3. **The exported `rimi-list.txt` format must stay byte-for-byte identical**, because a Cowork skill reads it. Do not change the line templates in `buildListText()` in `src/lib/shopping.js` — header lines, the `CATEGORY` upper-case headings, the `• Name — qty unit` bullet lines (bullet `•`, em dash `—`), blank lines between sections, the closing staples line, `fmtQty`, `CAT_ORDER`, or the filename. The test "rimi-list.txt is byte-identical to v3" in `tests/core.test.js` guards this against the original code. If a change would alter the format in any way, stop and ask first. (Which items appear and their amounts may change: staples, items ticked as at home and pantry stock are left off, and countable units round up.) Anything new the skill needs goes into `rimi-list.json` instead.

## Where things live

- `src/data/dinners.json`, `breakfasts.json`, `snacks.json` — recipe libraries. The server reads them on every request, so edits show up without a rebuild.
- `src/data/products.json` — Rimi product map, keyed by ingredient name: `lv` search term, last `product` bought, `packQty` (in the recipe's unit), `packLabel`, `price` per pack, `loose`/`minKg` for produce sold by weight, `lastsWeeks` for long-life items the pantry remembers, `note` for the shopper. The cart task updates `product`/`packQty`/`price` after each order.
- `src/lib/` — pure logic shared by the app, server and CLI: `home.js` (which home mode the screen leads with), `planner.js` (picks, locks, ratings, history, less-waste overlap, diet rules), `snapshot.js` (each order saves the recipes it was bought for, so library edits only change later weeks), `cooking.js` (the week being cooked is kept as `state.cooking` once the next week is planned; "made" marks per date in `state.made`; "made something else" swaps days so the groceries still add up), `fridge.js` (leftovers from a fridge photo in `state.fridge`: counted against next week's list for 7 days, minus what the rest of the cooking week still needs; the planner favours recipes that use them), `diet.js` (dietary preferences in `settings.diet`: ingredients never used, pilot-only items kept out of shared meals, minimum vegetarian dinner days, high-protein weighting, weekly extras), `shopping.js` (aggregation with case-insensitive merging, rounding, staples, pantry, exports), `roster.js` (calendar events → meals per day), `state.js` (state shape + migration), `validate.js`, `format.js` (the JSON layout used in src/data), `week.js` (Riga dates), `bridge.js` ("food from tonight": a second order for the rest of the current week when Sunday's order was missed, kept in `state.bridge` with the same per-order fields; earliest pickup, tonight's quick dinner, emergency basics, dinners from what's at home), `slots.js` (`slotView`/`withSlot` run the order logic on the bridge; `focusSlot` picks which order the CLI works on), `receipts.js` (Rimi invoice text → order lines; matches receipt names to ingredients by product / `preferred` / favourite `rimi` names, last prices paid, typical spend, and "usual buys": things bought in ≥ 25% of the last 12 orders, offered on the list as one-tap additions kept in `state.adds[weekOf]`; `settings.usualHidden` hides some). The planner's less-waste weighting is pack-aware: a candidate that fits in the rest of a pack the plan already opens (by `packQty`) gets an extra boost.
- `src/App.jsx`, `src/components/` — the UI. `src/lib/home.js` picks the home mode: planning (order not sent), sent (order sent, week not started — the list first, the week behind Week), cooking (today is in that week — today's meals first, each with its steps open; the rest of the week and the order each sit behind one tap; This week / Next week stays available so the following week can be planned even if Sunday's sync has not split it off yet), bridge (food from tonight). Planning leads with the fridge check and a seven-day strip (B/D counts; snack numbers only if any day has one; tap a day for the steppers; a hand-set day is underlined); the meals sit behind Meals, and the Rimi list stays collapsed (count and cost, a few exception rows, full list on tap). Filters, Plan again and Sync now sit behind Adjust. After a fridge scan is saved it is one line. The assistant's address is only in Settings. While cooking, the floating bar names the next meal and marks it made; Send and an honest failure still win over that. An email that never left is titled "The list didn't send"; a cart failure stays "Cart not filled". List rows use one capitalised name and no emoji. The title sticks and shrinks as you scroll, and the bar leaves while the finger is moving. The floating bar is Send while you're planning, and I booked it once the cart is filled. Styling lives in `src/app.css`: CSS variables for light, dark and high-contrast modes, plus classes (`card`, `pill`, `btn`, `chip-btn`, `label`, `list-row`, `glass-bar`, `collapse`, `week-strip`, `tap`/`hit` for press feedback and 44pt tap areas (`.hit` is `position: relative`, so the expanded target stays on that control)). `src/ui.jsx` has the shared pieces (Icon, Collapse, Accordion, Stepper). Visual language: iOS structure (large title, grouped rounded cards, floating glass bar, SF type that follows the system text size) on a Knog-style canvas (warm grey, black ink, small uppercase labels in the system face, black sentence-case CTAs, + / − accordions). Respect reduced motion, reduced transparency and increased contrast.
- `src/useGalds.js` — state sync: the server's `state/galds.json` is the source of truth; localStorage is a fallback copy. While the page is visible it looks again every 5 seconds, and every 2 seconds while an email is still sending.
- `server/` — `index.js` (HTTP API + static files), `core.js` (calendar sync, approve, fill result), `store.js` (state file), `data.js` (data files), `scan.js` (recipe photo → Claude Opus 5.5 → draft for the Add a recipe form; also the shared `parseWithClaude` helper; key from `ANTHROPIC_API_KEY` or `state/secrets.env`, never commit it), `fill.js` (on Send to Rimi, starts `claude -p --chrome` on `cowork/fill-now.md` to fill the cart at once; falls back to the scheduled task if Claude Code isn't logged in or Chrome isn't connected), `mail.js` (emails a structured list — pack counts, Latvian search terms, the same JSON the cart skill reads, and the pickup rules — to `settings.assistant.email` from Gmail via an app password in state/secrets.env; Send uses it instead of fill.js when `settings.assistant.via` is "email". The email says tofu may reserve a slot only after a yes, and must not pay or place the order. A later yes or no in the app sends only that short instruction, never the shopping list again; if that note fails, the order stays sent and the answer shows the error. "The cart is ready" records what you saw and does not read tofu's reply or open Rimi. The phone is answered as soon as the order is `sending`, and the status becomes `sent` when Gmail accepts it, or `error` if it doesn't. "hand" means you shop it yourself from a checklist in the app, order status `manual`), `push.js` (Web Push to the phones; keys and subscriptions in state/, sent by `galds result`/`fail` when GALDS_NOTIFY=1, i.e. during instant fills), `calendars.js` + `ics.js` (calendar iCal links in state/calendars.json, never sent to the phones; Sync now), `nudge.js` (missed-Sunday push reminders, once each), `fridge.js` (1–3 fridge photos → Claude → leftovers in library names/units for the Fridge check card; photos are not stored), `receipts.js` (Settings → Rimi receipts or `galds receipts <pdf…>`: invoice PDFs → text via macOS PDFKit (`pdftext.jxa`) → `state/receipts.json` (products, prices and totals only, never the invoice's name or address) → updates `price` of the usual product in products.json and the small `state.purchases` summary; recomputed on server start).
- `scripts/galds.js` — CLI for the Cowork scheduled tasks. `cowork/` — the Rimi skill and the scheduled task prompts.
- `state/` — runtime data (plan, pantry, ratings, history, order). Not code; don't commit or hand-edit while the server runs.

## Recipe format

Dinner:

```json
{
  "id": "unique-id",
  "name": "Display name",
  "time": 30,
  "veg": false,
  "batch": false,
  "tags": ["quick"],
  "ingredients": [
    { "n": "Chicken breast", "q": 400, "u": "g", "c": "Meat & poultry" }
  ],
  "steps": ["Step one.", "Step two."]
}
```

- Dinners also carry `"protein": "~45 g"` (estimate per serving, from raw ingredients); the high-protein preference uses it.
- `time` is minutes; `time <= 30` qualifies for "Under 30 min". `veg: true` → "Vegetarian". `batch: true` → keeps 2–3 days, used for meal-prep blocks.
- Breakfasts have no `veg`/`batch`/`tags`; they have `"protein": "~22 g"` (per serving). Snacks have only id, name, time, ingredients, steps — grab-and-go things that can be eaten while driving.
- Ingredient fields: `n` name, `q` quantity (per 2 servings), `u` unit, `c` category — one of `Produce`, `Meat & poultry`, `Dairy & eggs`, `Bakery`, `Frozen`, `Pantry`.
- Reuse the exact `n`, `u` and `c` of existing ingredients (e.g. `"Onion"` / `"pcs"` / `Produce`) so the list merges them; `check-data` fails if the same name appears with a different unit or category. New ingredients should also get an entry in `products.json` with at least an `lv` search term.
- `id` must stay stable: plans, locks, ratings and history refer to recipes by `id`. A saved plan that references a removed `id` is dropped on load.

## Adding a family recipe from a photo or text

1. Transcribe it. Keep the Latvian name if it has one (e.g. "Vecmāmiņas kotletes"), and write the steps in short English sentences.
2. Scale every quantity to 2 servings and convert to the library's units (g, ml, pcs, tbsp, tsp, bunch, cloves, slices, stalks, sachet). "Pinch"/"to taste" items that are salt or pepper can be left out.
3. Map each ingredient onto an existing name where one fits; otherwise add a new one and a `products.json` entry with its Latvian search term.
4. Check the no-seafood rule and the household's dietary preferences (Settings → Dietary preferences, `settings.diet` in `state/galds.json`: only chicken breast/mince, beef or turkey mince; no pork; bananas and prosciutto only in the pilot's own snacks), estimate protein per serving, then append it to the right JSON file and run `npm run check-data`.
5. Tell the user what you assumed (servings, conversions, anything illegible).

## Calendars

- Three Google calendars: the pilot roster (airBaltic, base RIX), the partner's work calendar, and the personal calendar (only used for the pickup slot). Their IDs are in `CLAUDE.local.md` (not committed); `cowork/scheduled-tasks.md` uses `<PILOT_CALENDAR_ID>`, `<PARTNER_CALENDAR_ID>` and `<PERSONAL_CALENDAR_ID>` placeholders.
- The calendars are read continuously (scheduled task `galds-calendar-sync`, 4× a day, `galds week --auto` + `galds calendar`): `syncCalendar` in `server/core.js` keeps `state.cfgCalendar` (the days as the calendars last gave them) so only days whose calendar changed are updated and hand-set days stay; a week whose order was sent isn't re-planned, a warning lists the change. Without iCal links, `server/calendars.js` uses the task's saved `state/<kind>.json` copies (under 36 h old) for food-from-tonight orders.
- Orders are prepared one week ahead (`nextPickupSunday` / `defaultWeekOf` in `src/lib/week.js`): the Sunday run plans the week after next, picked up the coming Sunday. Pickup slot rules are in `src/lib/pickup.js` (14:00–18:00 preferred, never before 12:00, manual after a Saturday night duty or when away). The app never pays, books a slot, or enters Rimi credentials. When the list is emailed, tofu may reserve a slot from those rules, and only after asking and getting a yes; tofu does not pay or place the order. The Mac cart task only suggests a slot (Rimi holds a reserved slot just 45 min). Afterwards the cart task reads the booked slot from Rimi's orders page (`galds booked`, order status `placed`, top-level `state.booked`) and adds it to the personal Google Calendar (`galds in-calendar`); the app can also record it via `POST /api/order/booked`.
- Rules are in the header comment of `src/lib/roster.js`; the dinner cutoff and early check-in times are user settings. `tests/fixtures/` holds a trimmed copy of October 2026 for the tests.
