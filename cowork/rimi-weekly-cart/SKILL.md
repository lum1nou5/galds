---
name: "rimi-weekly-cart"
description: "Fill the Rimi e-veikals (Rimi Drive) cart from a weekly shopping list using the Claude in Chrome browser extension. Use this skill whenever the user mentions Rimi, groceries, the weekly shop, filling the cart, ordering food, Galds, or points to a shopping list file — even if they just say \"do the groceries\" or \"run the weekly list\". Never place the order or touch payment; stop at a filled cart."
---

# Rimi Weekly Cart

Fill the Rimi online grocery cart from the shopping list and suggest a Rimi Drive pickup slot, then hand back to the human, who books the slot and pays. Orders are prepared a week ahead: the list is for the week after the coming Sunday, picked up that Sunday.

## Hard rules (read first)

1. **Never check out or reserve a slot.** Never click "Apmaksāt", "Pasūtīt", "Maksāt", "Turpināt" in the time-slot picker, or any payment/confirm button. Never enter or select card details. Rimi holds a reserved slot for only 45 minutes, so the user books the slot and pays together. The task ends with a full cart, a suggested pickup slot and a summary report.
2. **Never add seafood.** The household has a shellfish allergy (oysters) and eats no seafood at all. If a search result or suggested substitute contains fish, shellfish, or seafood of any kind, skip it and flag it in the report. Check sauces and dressings too: many Caesar dressings and Worcestershire sauces contain anchovies — only add one whose ingredients show no fish.
3. **Pause for humans.** If a login page, CAPTCHA, or delivery-slot dialog appears, stop and ask the user to handle it. (In an unattended Galds run, record it as a failure instead — see below.)
4. **When unsure, skip and report.** A missing item in the report is better than a wrong item in the cart.

## Household preferences

- **Apples: Royal Gala only.** Never buy any other apple variety, even if cheaper or discounted.
- **Eggs: free-range only** ("brīvās turēšanas olas", egg code 1; organic/bio code 0 is fine too). Never cage or barn eggs ("kūtī dētas", codes 2–3), even if that's all that's in stock — then report eggs as not found.
- **Bread:** only the loaves listed in the item's `preferred` (any of them is fine).
- **Protein yoghurts/puddings:** flavoured ones only, never plain/natural, and all different (see `variety`).
- **Parmesan:** Džiugas hard cheese 100 g is the accepted cheaper substitute.
- **Chicken breast:** Rimi mini fillets (400 g) are an accepted substitute.
- **Cottage cheese:** 0.5% (`vājpiena biezpiens 0,5%`) is the daily cheese. 9% (`biezpiens 9%`) is only for cottage cheese pancakes. Buy each line as written. Never fill a 0.5% line, or a plain "biezpiens" search, with the 9% cheese.

## Inputs

Look in the working folder (normally `~/Desktop/groceries`) for:

1. **`rimi-list.json`** (preferred, written by the Galds app). Each entry in `items` has:
   - `name`, `category`, `need: { qty, unit }` — the amount the recipes need (not a package size)
   - `search` — the Latvian search term to use
   - `product` — the exact product bought last time, if known; prefer it
   - `packLabel`, `packs` — pack size and how many packs cover the need, when known
   - `loose`, `minKg` — sold by weight; the site enforces a minimum
   - `targetKg` — for loose produce counted in pieces: the weight to buy, from a realistic weight per piece (e.g. 3 bell peppers ≈ 0.75 kg)
   - `note` — household notes for this item (follow them)
   - `preferred` — a short list of accepted products (`code`, `name`, `url`): buy one of these, any is fine (open the `url` or search the name). Only if none is available, report the item as not found rather than picking something else.
   - `variety` — buy this many **different** products, one of each (e.g. 6 different flavoured protein yoghurts/puddings), instead of several of one kind
   - `extra` — a weekly item the user always wants (not from a recipe)
   - `skipped` lists items deliberately left off (staples, things already at home) — do not add them.
2. **`rimi-list.txt`** (same list, human-readable). Use it only if there is no JSON. Lines starting with `•` are items; the quantity after the dash is the **needed amount**, not a package size.

If neither exists, ask the user to paste the list.

## Workflow

1. **Open the store.** Navigate to https://www.rimi.lv/e-veikals. Confirm the user is logged in and the correct store/delivery method (Rimi Drive pickup) is selected. If not, pause and ask.
2. **Check the cart is empty** (the free "Dāvana" sample doesn't count). If it still holds groceries, last week's order probably hasn't been paid yet: don't add anything, report "Cart not empty — previous order not placed yet" as the failure reason, and stop.
3. **Work through the list item by item.** For each item:
   - If `product` is given, search for that exact product first. If it's available, add `packs` of it (or enough to cover `need` if `packs` is empty).
   - Otherwise search with `search` (the Latvian term; see glossary below). If results are poor, retry with the English name or a simpler word.
   - **Choosing a product:** prefer (a) a previously bought product if the site highlights one, (b) a plain/basic version over flavored or premium variants, (c) Rimi own brand or mid-priced options when equivalent. Avoid multipacks unless quantity demands it.
   - **Quantity:** round UP to the nearest package size that covers the needed amount (need 300 g sour cream → one 360 g tub, not two). For loose produce sold by weight, set the weight directly. When the item has `targetKg`, buy by that weight, not by Rimi's piece count: use the number of quantity steps whose weight is closest to `targetKg` (on a tie, the lower one). **Ignore "Aptuvenais gabalu skaits"** — Rimi assumes heavy pieces (≈0.45 kg per large pepper), so ordering by its piece count buys far too much (3 "pieces" of paprika = 1.35 kg ≈ 5 real peppers). Loose produce often has an enforced minimum weight (e.g. ~1 kg of apples, ~0.35 kg of limes); accept the minimum and note it in the report.
   - Add to cart and record what was actually added (product name, pack size, count, price per pack).
4. **Verify the cart.** Open the cart review page (https://www.rimi.lv/e-veikals/lv/apskati-pirms-maksa) and cross-check against the list. Fix obvious errors (duplicates, wrong quantity, loose produce far above need — step it down to the site minimum).
4b. **Apply this month's best discount code** (Rimi "mēneša kodi"). Rimi allows **one code per order**.
   - Read the current codes on Rimi's own page https://www.rimi.lv/e-veikals/lv/jaunumi ("Tavi mēneša kodi"). Use only codes published there — never codes from anywhere else.
   - Work out which one saves most on this cart and try them best-first. Usually: a Rimi Drive % code with the highest % (e.g. 11DRIVE15, once a month), then the reusable Drive % code (e.g. 11DRIVE10), then the general % code (e.g. 11GROZAM10). These % codes apply only to items without another discount, so the saving is the % of those items. A gift code ("dāvanā", needs a cart of 75 € or more) only when its gift is worth more than the % saving. Skip delivery codes (we use Drive) and category codes that don't match the cart (e.g. sweets).
   - On the cart review page enter it under "Pievienot atlaižu kodu" and apply. Check that the total dropped. If Rimi rejects it (already used this month, not applicable), remove it and try the next one.
   - Applying a code isn't checking out: don't press anything that leads to payment.
   - Record the code and the saving in the report and in `rimi-cart.json` (`discountCode`, `discount`). If no code applies, say so.
5. **Suggest a pickup slot** (don't reserve it). Read `pickup` in `rimi-list.json`:
   - `status: "book"` — on the cart review page click "Izvēlies ērtāko saņemšanas laiku", choose the `pickup.date` day tab (a Sunday) and read which Rimi Drive slots say "Laiks ir pieejams". Pick the **earliest available slot that starts at or after `pickup.from` and ends by `pickup.to`**, avoiding the `busy` times, never starting before 12:00. Then close the picker with ✕ or "Atpakaļ" — **never press "Turpināt"**. If no slot fits, suggest none and say why.
   - `status: "manual"` — suggest nothing; note `pickup.reason` in the report.
6. **Report.** In the working folder write:
   - `rimi-cart-report.md` with three sections — **Added** (list item → actual product, size × count, price), **Substituted** (what was chosen instead and why), **Not found / skipped** (items needing human attention, with reason) — ending with the cart total.
   - `rimi-cart.json` (when the input was `rimi-list.json`), exactly this shape:

     ```json
     {
       "status": "filled",
       "cartTotal": 41.37,
       "added": [
         { "item": "Rice", "product": "Gargraudu basmati rīsi Rimi Planet 400g", "packLabel": "400 g", "packQty": 400, "count": 1, "price": 1.39 }
       ],
       "substituted": [
         { "item": "Parmesan", "product": "Cietais siers Džiugas 40% 12 mēn. 100g", "packLabel": "100 g", "packQty": 100, "count": 1, "price": 2.69, "reason": "no small parmesan pack" }
       ],
       "notFound": [ { "item": "Fresh dill", "reason": "out of stock" } ],
       "notes": ["Limes: site minimum 0,35 kg"],
       "suggestedSlot": "Sun 1 Nov 14:00–16:00",
       "discountCode": "11DRIVE15",
       "discount": 4.12
     }
     ```

     - `item` is the list item's `name`, spelled exactly as in the list.
     - `price` is the price of **one** pack, in euros, as a number.
     - `packQty` is the pack size **in the list item's unit** (`need.unit`): grams for g, millilitres for ml, pieces for pcs. Leave it out when the units don't match (e.g. garlic listed in cloves) or the item is loose.
     - `cartTotal` is the cart total shown by Rimi, including fees.
     - `suggestedSlot` is the suggested slot as "Sun 1 Nov 14:00–16:00" (seen available in the picker), or omit it when there's no suggestion.
     - `discountCode` / `discount` — the monthly code applied and the euros it saved (as shown by Rimi), or omit both when none applied. `cartTotal` is the total after the code.
7. **Stop.** Tell the user the cart is ready, the suggested pickup slot (or that they choose it), and that they book the slot and pay together in Rimi. Do not proceed further.

## Checking a placed order (Galds, read-only)

After the user pays, Galds wants the booked pickup slot. Open https://www.rimi.lv/e-veikals/lv/mans-konts/mani-pasutijumi ("Mani pasūtījumi") and read the **Aktīvie pasūtījumi** block only. Each active order shows:

```
Pasūtījuma datums 21.10.2026
Pasūtījuma numurs 1113273662
Saņemšana Oktobris 25, 14:00-16:00, Rimi Spice, Lielirbes iela 29, Rīga, LV-1046
Summa apmaksai 73,93 €
```

"Saņemšana" is the pickup: month name in Latvian (Janvāris … Oktobris, Novembris, Decembris), day, slot, store. This page is read-only for you: never click "Atcelt" (cancels the order), "Pievieno produktus", "Mainīt piegādes veidu" or anything else on it. If there is no active order, the user hasn't paid yet.

## Rimi site notes (learned Oct 2026)

- Search: `https://www.rimi.lv/e-veikals/lv/meklesana?query=<term>`. Each result is a `.product-grid__item` with a `[data-product-code]`; "Pievienot grozam" adds one, "Palielināt"/"Samazināt" step the quantity. Reading the cards and clicking these buttons with JavaScript is much faster than screenshots.
- Loose produce steps differ per product: large red paprika (80+ mm) steps by 0.45 kg, carrots by 0.8 kg (minimum 0.8 kg), red onion minimum 0.62 kg, bananas 1 kg. Read the step weight from the quantity field after one click, then aim for `targetKg`. Rimi's "Aptuvenais gabalu skaits" overestimates piece weight — don't order by it.
- Cart review page: `/e-veikals/lv/apskati-pirms-maksa` (`/cart` is a 404). The slot picker ("Izvēlies ērtāko saņemšanas laiku") lists Rimi Drive slots per day (e.g. 12:00–14:00, 14:00–16:00, 16:00–18:00); pressing "Turpināt" reserves a slot for only 45 minutes ("Rezervēts 44:51"), which is why the task only suggests one.
- Products in a saved cart can become unavailable later ("Produkts nav pieejams!") — replace them with the closest available product. Rimi adds a free "Dāvana" sample sometimes — leave it.
- Not sold online (Oct 2026): curry paste (Thai curry sauces may contain fish sauce — skip), protein powder.

## Latvian search glossary

`rimi-list.json` already carries a `search` term for each item. For a plain text list:

| List item | Search term |
|---|---|
| Sour cream | skābais krējums |
| Cooking cream | saldais krējums |
| Buckwheat | griķi |
| Pearl barley | grūbas |
| Rye bread | rupjmaize |
| Fresh dill | dilles |
| Mushrooms | šampinjoni |
| Chicken thighs | vistas šķiņķīši / vistas ciskas |
| Chicken breast | vistas fileja |
| Beef strips | liellopa gaļa strēmelēs |
| Beef mince | liellopa maltā gaļa |
| Beef & pork mince | maltā gaļa (liellopa/cūkgaļas) |
| Pork loin cutlets | cūkgaļas karbonāde |
| Canned tomatoes | tomāti savā sulā |
| Kidney beans | sarkanās pupiņas |
| Red lentils | sarkanās lēcas |
| Breadcrumbs | rīvmaize |
| Courgette | kabacis |
| Bell pepper | paprika |
| Cherry tomatoes | ķiršu tomāti |
| Romaine lettuce | romiešu salāti |
| Spinach | spināti |
| Eggs | olas |
| Butter | sviests |
| Flour | kviešu milti |
| Potatoes | kartupeļi |
| Carrots | burkāni |
| Onion | sīpoli |
| Garlic | ķiploki |
| Cucumber | gurķi |
| Apples (Royal Gala only) | āboli royal gala |
| Greek yogurt | grieķu jogurts |
| Cottage cheese 0.5% (biezpiens) | vājpiena biezpiens 0,5% |
| Cottage cheese 9% (biezpiens) | biezpiens 9% |
| Drinking yogurt pouch | dzeramais jogurts paciņā |
| Curd snack bar (kārums) | kārums biezpiena sieriņš |
| Lime | laims |
| Red onion | sarkanie sīpoli |
| Honey | medus |
| Mixed nuts | riekstu maisījums |
| Nutmeg | muskatrieksts |
| Parmesan | parmezāns (Džiugas hard cheese is an accepted cheaper substitute) |
| Rice | rīsi |

For anything not in the glossary, translate to Latvian before searching; fall back to English if results are empty.

## Edge cases

- **Out of stock:** pick the closest same-category substitute (different brand, nearest size). Log it under Substituted. Cottage cheese is the exception: 0.5% and 9% are different products, and one must not replace the other.
- **Item is a staple** (salt, pepper, oil noted as "assumed at home" on the list footer): skip unless explicitly listed.
- **Ambiguous item** ("pasta" with no shape): choose a common default (penne or spaghetti) and log the choice.
- **Price shock:** if any single item exceeds €15, don't add it — flag it for human decision.
