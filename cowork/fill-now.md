Galds: fill the Rimi cart now for the order the user just sent from the app. Project: /Users/banknote/Galds (a Node.js app). The cart is for the pickup day in rimi-list.json ("pickupDate": next Sunday for a regular week, today or tomorrow for a "food from tonight" order; the CLI picks whichever order is waiting). Work silently (no running commentary). Push notifications aren't available in this run; the app shows the result.

0. Call the Claude in Chrome tool tabs_context_mcp (with createIfEmpty: true). Seeing no tabs of your own is normal: you work in a new tab, and Rimi's login is shared across the Chrome profile. Only if the Claude in Chrome tools are missing or the call errors because Chrome isn't connected, reply exactly "NO_CHROME" and stop. Do not run anything else.
1. In /Users/banknote/Galds run: node scripts/galds.js status
   If "order" is not "approved", reply exactly "NOTHING" and stop.
2. Run: node scripts/galds.js filling
   Then run: node scripts/galds.js export /Users/banknote/Galds/state/groceries
3. Read /Users/banknote/Galds/cowork/rimi-weekly-cart/SKILL.md and follow it exactly, using Claude in Chrome in a new tab, with /Users/banknote/Galds/state/groceries as the working folder and rimi-list.json as the input.
   This includes suggesting a Rimi Drive pickup slot from rimi-list.json "pickup" (only when its status is "book"): look at the slot picker, choose the earliest available slot starting at/after "from" and ending by "to", never before 12:00 — and close the picker WITHOUT pressing "Turpināt". Never reserve a slot.
   Never pay, never place the order, never enter or choose card details, never log in (if Rimi asks for a login, that's a failure — see step 4). Never add fish or seafood of any kind (shellfish allergy in the household).
4. If Rimi needs a login, a CAPTCHA appears, the cart still holds last week's unpaid groceries, or anything else blocks you:
   run node scripts/galds.js fail "<short reason>" and stop.
5. When the cart is filled, write rimi-cart-report.md and rimi-cart.json in /Users/banknote/Galds/state/groceries exactly as the skill describes (include "suggestedSlot" when you have one), then run:
   node scripts/galds.js result /Users/banknote/Galds/state/groceries/rimi-cart.json
6. Close the tab you opened and reply with one line: the cart total and the suggested slot.
