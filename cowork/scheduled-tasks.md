# Galds scheduled tasks (Claude → Scheduled)

Orders are prepared one week ahead: on Sunday Galds plans the week after next and the cart is picked up the following Sunday.
If you move to another Mac, recreate these tasks with the same schedule and prompt (adjust paths if the project lives elsewhere). Replace `<PILOT_CALENDAR_ID>`, `<PARTNER_CALENDAR_ID>` and `<PERSONAL_CALENDAR_ID>` with your own Google calendar IDs (the filled-in copy is `cowork/scheduled-tasks.local.md`, not committed).

## galds-calendar-sync — daily 07:00, 12:00, 17:00, 21:00 (`0 7,12,17,21 * * *`)

Replaces the old Sunday-only galds-plan-week: the calendars are read through the week, so the plan follows roster and duty changes. Days set by hand in the app stay unless that day's calendar changes, and a week whose order was sent is never re-planned (the week card warns instead). The copies saved in state/ are also what "food from tonight" uses when no calendar links are set.

```
Galds calendar sync. Project: /Users/banknote/Galds (a Node.js app; Node is in ~/.local/node/bin, so start shell commands with: export PATH="$HOME/.local/node/bin:$PATH"). This runs several times a day so the meal plan always follows both people's calendars. Do not touch the Rimi cart, do not book anything, do not create or change calendar events, and never print the calendar IDs or event details in the reply beyond the day summary.

1. In /Users/banknote/Galds run: node scripts/galds.js week --auto
   It prints JSON with weekOf, fetchFrom and fetchTo. (It picks the week the app is planning; once that week has begun or its order is placed in Rimi it moves on to the next one.)
   Also run: node scripts/galds.js status   and note "weekOf" (call it oldWeek).
2. With the Google Calendar connector, call list_events for each calendar below with startTime = fetchFrom, endTime = fetchTo, orderBy "startTime", pageSize 250 (follow nextPageToken until done):
   a. the airBaltic roster (the pilot): calendarId "<PILOT_CALENDAR_ID>"
   b. the partner's work calendar: calendarId "<PARTNER_CALENDAR_ID>"
   c. the pilot's personal calendar: calendarId "<PERSONAL_CALENDAR_ID>"
   Save them to /Users/banknote/Galds/state/pilot.json, state/partner.json and state/personal.json as JSON of the form {"events": [...]}, then chmod 600 those three files.
   If a response was too large and the tool saved it to a file, copy that file (with cp) instead of retyping it. If several pages came back, merge their events arrays into one file. If you must write events yourself, keep each event's summary, start, end, location and status exactly as returned.
   If a calendar read fails, leave its old file untouched.
3. If the roster and the partner calendar reads both failed, stop and reply "Couldn't read the calendars." (If this is the 07:00 run, also send a push notification "Galds: couldn't read the calendars — check the week by hand in the app".)
4. Run: node scripts/galds.js calendar --pilot state/pilot.json --partner state/partner.json --personal state/personal.json --week <weekOf from step 1>
   It prints the planned days (B = breakfasts, S = commute snacks, D = dinners, with people counts) and the warnings. Days the user set by hand stay as they are unless that day's calendar changed; a week whose order was already sent is not re-planned (a warning says what changed instead).
5. Send a push notification (PushNotification tool, under 200 characters) only when:
   - weekOf differs from oldWeek (a new week was planned), e.g. "Galds: week of 21 Dec is planned from your calendars — 9 dinners. Review it and tap Send to Rimi."; or
   - a warning starts with "The calendars changed after the order was sent", e.g. "Galds: your calendars changed after the order was sent (Thu, Fri) — check the list."
   Otherwise send nothing.
6. Reply with the week, the day summary from step 4 and any warnings.
```

## galds-fill-cart — daily 09:00, 13:00, 17:00, 21:00 (`0 9,13,17,21 * * *`)

```
Galds: fill the Rimi cart if an order is waiting, and put the booked pickup in Google Calendar once the user has paid. Project: /Users/banknote/Galds (a Node.js app). Orders are a week ahead: the cart is for pickup next Sunday, except a "food from tonight" order (status shows "slot": "bridge"), which is picked up on its own "pickupDate", often today. The CLI always works on the order that is waiting; there can be two open at once.

1. In /Users/banknote/Galds run: node scripts/galds.js status
   - If "order" is "filling" and "fillingAt" is more than 90 minutes ago, run: node scripts/galds.js fail "The previous fill run stopped before finishing"
     then send a push notification "Galds: the Rimi cart fill stopped halfway — tap Send again to retry" and stop.
   - If "order" is "sending" (the list is still being emailed to the shopping assistant): stop and reply "Nothing to fill." Never fill a "sending" order.
   - If "order" is "filled" (cart ready, waiting for the user to pay) or "sent" (the list was emailed to the user's shopping assistant, which fills the cart — never fill a "sent" order here): do step A, then step B if A recorded a booking, then stop.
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
