# Galds scheduled tasks (Claude → Scheduled)

Orders are prepared one week ahead: on Sunday Galds plans the week after next and the cart is picked up the following Sunday.
If you move to another Mac, recreate these two tasks with the same schedule and prompt (adjust paths if the project lives elsewhere). Replace `<PILOT_CALENDAR_ID>`, `<PARTNER_CALENDAR_ID>` and `<PERSONAL_CALENDAR_ID>` with your own Google calendar IDs (the filled-in copy is `cowork/scheduled-tasks.local.md`, not committed).

## galds-plan-week — Sundays 08:00 (`0 8 * * 0`)

```
Galds weekly planning. Project: /Users/banknote/Galds (a Node.js app). Orders are prepared one week ahead: today's run plans the week that starts the Monday after NEXT Sunday, picked up next Sunday. Do not touch the Rimi cart in this task.

1. In /Users/banknote/Galds run: node scripts/galds.js week
   It prints JSON with weekOf, pickupDate, fetchFrom and fetchTo.
2. With the Google Calendar connector, call list_events for each calendar below with startTime = fetchFrom, endTime = fetchTo, orderBy "startTime", pageSize 250 (follow nextPageToken until done):
   a. the airBaltic roster: calendarId "<PILOT_CALENDAR_ID>"
   b. the partner's work calendar: calendarId "<PARTNER_CALENDAR_ID>"
   c. the user's personal calendar: calendarId "<PERSONAL_CALENDAR_ID>"
   Save them to /Users/banknote/Galds/state/pilot.json, state/partner.json and state/personal.json as JSON of the form {"events": [...]}.
   If a response was too large and the tool saved it to a file, copy that file (with cp) instead of retyping it. If several pages came back, merge their events arrays into one file. If you must write events yourself, keep each event's summary, start, end and location exactly as returned.
3. If the roster and partner calendar reads both failed, skip step 4, send a push notification "Galds: couldn't read the calendars — set the week by hand in the app" and stop.
4. Run: node scripts/galds.js calendar --pilot state/pilot.json --partner state/partner.json --personal state/personal.json --week <weekOf from step 1>
   It prints the planned days (B = breakfasts, S = commute snacks, D = dinners, with people counts) and the suggested pickup window ("pickup": status "book" with a from time, or "manual" with a reason). Nothing is booked in Rimi.
5. Send one push notification (PushNotification tool, under 200 characters), for example:
   "Galds: week of 2 Nov is planned — 6 dinners. Suggested pickup Sun 1 Nov from 14:00. Review it and tap Send to Rimi."
   If pickup status is "manual", say "no pickup suggestion (<reason>)" instead.
6. Reply with the day summary and pickup window from step 4.
```

## galds-fill-cart — daily 09:00, 13:00, 17:00, 21:00 (`0 9,13,17,21 * * *`)

```
Galds: fill the Rimi cart if an order is waiting, and put the booked pickup in Google Calendar once the user has paid. Project: /Users/banknote/Galds (a Node.js app). Orders are a week ahead: the cart is for pickup next Sunday, except a "food from tonight" order (status shows "slot": "bridge"), which is picked up on its own "pickupDate", often today. The CLI always works on the order that is waiting; there can be two open at once.

1. In /Users/banknote/Galds run: node scripts/galds.js status
   - If "order" is "filling" and "fillingAt" is more than 90 minutes ago, run: node scripts/galds.js fail "The previous fill run stopped before finishing"
     then send a push notification "Galds: the Rimi cart fill stopped halfway — tap Send again to retry" and stop.
   - If "order" is "filled" (cart ready, waiting for the user to pay) or "sent" (the list was emailed to the user's own shopping assistant, which fills the cart — never fill a "sent" order here): do step A, then step B if A recorded a booking, then stop.
   - Otherwise, if "calendarTodo" is "create" or "update", do step B first and then carry on below.
   - If "order" is not "approved", stop here and reply "Nothing to fill." Do nothing else.
2. Run: node scripts/galds.js filling
   Then run: node scripts/galds.js export /Users/banknote/Desktop/groceries
3. Read /Users/banknote/Galds/cowork/rimi-weekly-cart/SKILL.md and follow it exactly, using Claude in Chrome, with /Users/banknote/Desktop/groceries as the working folder and rimi-list.json as the input. Work silently (no running commentary).
   This includes suggesting a Rimi Drive pickup slot from rimi-list.json "pickup" (only when its status is "book"): look at the slot picker, choose the earliest available slot starting at/after "from" and ending by "to", never before 12:00 — and close the picker WITHOUT pressing "Turpināt". Never reserve a slot (Rimi holds it only 45 minutes; the user books it when paying).
   Never pay, never place the order, never enter or choose card details. Never add fish or seafood of any kind (shellfish allergy in the household).
4. This run is unattended. If Rimi needs a login, a CAPTCHA appears, Chrome or the Claude in Chrome extension is not available, the cart still holds last week's unpaid groceries, or anything else blocks you:
   run node scripts/galds.js fail "<short reason>", send a push notification "Galds: couldn't fill the Rimi cart — <reason>", and stop.
5. When the cart is filled, write rimi-cart-report.md and rimi-cart.json in /Users/banknote/Desktop/groceries exactly as the skill describes (include "suggestedSlot" when you have one), then run:
   node scripts/galds.js result /Users/banknote/Desktop/groceries/rimi-cart.json
6. Send one push notification (under 200 characters), for example:
   "Galds: Rimi cart ready — 73,53 €. Suggested pickup Sun 1 Nov 14:00–16:00 — book it and pay in Rimi."
   If there's no suggestion, say "choose a pickup slot when you pay (<reason>)".

A. Has the user paid? With Claude in Chrome open https://www.rimi.lv/e-veikals/lv/mans-konts/mani-pasutijumi and read only the "Aktīvie pasūtījumi" block (see "Checking a placed order" in the skill). This page is read-only: never click anything on it, above all not "Atcelt" (it cancels the order).
   - If Rimi wants a login, Chrome isn't available, or no active order has its pickup ("Saņemšana", e.g. "Oktobris 25, 14:00-16:00, Rimi Spice, …") on "pickup.date" from step 1, stop quietly: no notification, no fail. A later run checks again.
   - Otherwise run: node scripts/galds.js booked --date <YYYY-MM-DD> --from <HH:MM> --to <HH:MM> --total <"Summa apmaksai" as 73.93> --order <"Pasūtījuma numurs"> --place "<store and street, e.g. Rimi Spice, Lielirbes iela 29, Rīga>" --source rimi
     It prints "booked" and "calendarTodo".
B. Calendar. Use "booked" from the last command (date, from, to, place, orderNo, total, calendar.eventId). With the Google Calendar connector, on the user's personal calendar (calendarId "<PERSONAL_CALENDAR_ID>"):
   - calendarTodo "create": search_events for "Rimi Drive pickup"; if an event is already on booked.date, use its id. Otherwise create_event with summary "🚗 Rimi Drive pickup", startTime "<date>T<from>:00", endTime "<date>T<to>:00", timeZone "Europe/Riga", location <place>, description "Rimi order <orderNo> · <total> € (paid). Added by Galds.", overrideReminders [{"method":"popup","minutes":1440},{"method":"popup","minutes":60}], no attendees.
   - calendarTodo "update": update_event with eventId booked.calendar.eventId, the new startTime/endTime and timeZone "Europe/Riga".
   Then run: node scripts/galds.js in-calendar <eventId>
   Send one push notification, e.g. "Galds: Rimi pickup Sun 25 Oct 14:00–16:00 is in your calendar." (or "moved to …" for an update).
```
