# Galds setup

How the pieces fit:

Orders are prepared **one week ahead**: each Sunday plans the week after next, picked up the following Sunday.

```
Daily 07/12/17/21   Scheduled task "Galds · read the calendars" (galds-calendar-sync)
               reads your airBaltic roster, your partner's and your personal calendar
               -> node scripts/galds.js week --auto  (the week being planned; moves on to the next one
                  once its order is placed in Rimi or the week has begun)
               -> node scripts/galds.js calendar ...   (days, people, commute snacks, plan,
                  suggested pickup window for next Sunday: 14:00–18:00, never before 12:00,
                  no suggestion after a Saturday night duty or when you're away)
               days you set by hand stay unless that day's calendar changes; a sent order is
               never re-planned (the week card warns instead)
               -> notification only for a newly planned week or a change after sending

You (phone)    any day that week: check the plan, swap/lock meals, tick what you have -> Send to Rimi

Daily 09/13/17/21   Cowork task "Galds: fill the Rimi cart"
               if an order is waiting: writes rimi-list.txt/.json to ~/Desktop/groceries,
               fills the Rimi cart in Chrome and suggests an available pickup slot (skill: cowork/rimi-weekly-cart/SKILL.md),
               reports back -> the app shows "Cart ready · 73,53 € · Suggested pickup Sun 1 Nov 14:00–16:00"

You            book the suggested slot and pay together in Rimi (a reserved slot is held only 45 min).

Next cart-task run   reads Rimi's "Mani pasūtījumi" page (read-only), records the booked slot
               -> the app shows "Pickup booked · Sun 1 Nov 14:00–16:00"
               -> adds "🚗 Rimi Drive pickup" to your personal Google Calendar (reminders a day and an hour before)
               (or tap "enter it now" in the app; the next run adds it to the calendar)
```

Pay for each order before the next Sunday's planning run: the cart task stops if last week's groceries are still in the cart.

Everything runs on the Mac: the Galds server (`server/index.js`, port 5174), the state file (`state/galds.json`), and Cowork. The phone is a web app that talks to the Mac over Tailscale.

## 1. Server on the Mac

```bash
cd ~/Galds
npm install
./scripts/install-service.sh
```

This builds the app and installs a login service (`~/Library/LaunchAgents/lv.galds.server.plist`), so the server starts with the Mac and restarts if it crashes. Log: `state/server.log`. Remove it with `./scripts/uninstall-service.sh`.

The server only listens on `127.0.0.1`, so nothing else on your network can reach it. Tailscale gives your phones a private, HTTPS way in.

## 2. Tailscale (phone access from anywhere)

1. Install Tailscale on the Mac (Mac App Store or tailscale.com/download) and sign in.
2. Install Tailscale on your phone and your partner's phone, signed in to the same account (or invite your partner's account to your tailnet).
3. On the Mac, publish Galds inside your tailnet over HTTPS:

   ```bash
   /Applications/Tailscale.app/Contents/MacOS/Tailscale serve --bg 5174
   ```

   It prints an address like `https://macbook-air.tail1234.ts.net`. (If it asks, enable HTTPS certificates in the Tailscale admin console under DNS.)
4. On the phone, open that address in Safari → Share → **Add to Home Screen**. Galds now opens full-screen like an app.

**VPN:** don't run the Mullvad app alongside Tailscale (iOS allows one VPN at a time, and on the Mac it takes over DNS). Mullvad comes through Tailscale's Mullvad add-on instead: in the admin console, assign the device under Settings → General → Mullvad VPN, then choose an exit node on it (currently Tallinn, `ee-tll-wg-101.mullvad.ts.net`; there is no Latvian location). On a Mac: `Tailscale set --exit-node=ee-tll-wg-101.mullvad.ts.net --exit-node-allow-lan-access`. Keep the Mac's exit node nearby so Rimi doesn't challenge the Sunday cart run.

The Mac has to be awake and online for the phone app to work. While the MacBook is the server, set System Settings → Battery → Options → "Prevent automatic sleeping when the display is off" (on power adapter).

## 3. Cowork

- The two scheduled tasks live in Claude → Scheduled. They run while the Claude app is open; if it was closed, they run when it next opens.
- The cart task drives **Chrome with the Claude in Chrome extension**. Keep Chrome running and stay logged in to rimi.lv with Rimi Drive pickup selected.
- Replace the installed Rimi skill with `cowork/rimi-weekly-cart/SKILL.md` (Claude → Settings → Skills), so "do the groceries" by hand also uses `rimi-list.json` and teaches the product map. The scheduled task reads the file directly, so it works even before you do this.
- Need the cart filled outside the Sunday window? Tap Send to Rimi, then tell Cowork (from your phone with Dispatch, or on the Mac): "Run the Galds fill-cart task now."

### Filling the cart right away

When you tap **Send to Rimi**, the Galds server starts the cart fill immediately by running Claude Code headless with Claude in Chrome (`server/fill.js`, prompt in `cowork/fill-now.md`, log in `state/fill-now.log`). It uses your Claude plan, not the API key. One-time setup in Terminal on the Mac:

```bash
claude
```

Inside it, type `/login` and sign in with your Claude account, then `/chrome` and follow the steps to connect the Claude in Chrome extension. Type `/exit` when done.

Instant fills keep their list and report in `state/groceries` (macOS doesn't let background services write to the Desktop). They notify your phone through Web Push: in the home-screen app, Settings & pantry → Notifications on this phone → On.

Until that's set up (or if Chrome isn't connected), the app says so and the scheduled "fill the Rimi cart" task picks the order up at 09, 13, 17 or 21 as before.

### Shopping assistant by email

Settings & pantry → **Who fills the Rimi cart** → "Email my shopping assistant" (with its address) makes Send to Rimi email the prepared list there instead of starting the Claude fill. The order shows "Sent to your shopping assistant", and the scheduled cart task leaves it alone; after you pay it still records the booked pickup and adds it to your calendar.

Sending uses your Gmail with an app password (a separate 16-letter password just for Galds, not your normal one). Create it at https://myaccount.google.com/apppasswords (needs 2-Step Verification), then save it on the Mac:

```bash
read -s "PW?Gmail app password: " && printf 'GMAIL_USER=you@gmail.com\nGMAIL_APP_PASSWORD=%s\n' "${PW// /}" >> ~/Galds/state/secrets.env && unset PW
```

## 4. Recipe photos

"Add a recipe → Read from a photo" sends a photo (shrunk on the phone to about 1568 px) to the Mac, which asks Claude (Opus 5.5) to transcribe it into the form. You check it and tap Save. The photo isn't stored anywhere.

It needs an Anthropic API key on the Mac:

1. Create a key at console.anthropic.com (Settings → API keys) and add a little credit under Billing.
2. Save it on the Mac without it appearing on screen or in your shell history:

   ```bash
   read -s "KEY?Anthropic API key: " && printf 'ANTHROPIC_API_KEY=%s\n' "$KEY" > ~/Galds/state/secrets.env && chmod 600 ~/Galds/state/secrets.env && unset KEY
   ```

If the key starts with `sk-ant-usr-` (a user key, not tied to a workspace), also add the workspace ID (`wrkspc_…`, under Console → Settings → Workspaces):

```bash
read "WS?Workspace ID (wrkspc_...): " && printf 'ANTHROPIC_WORKSPACE_ID=%s\n' "$WS" >> ~/Galds/state/secrets.env && unset WS
```

The same key powers **Fridge check** (Next week tab, above the Rimi list): take up to three photos of the fridge and shelves, check Claude's estimate of what's left, and next week's list buys less. What tonight's and the rest of this week's meals still need is held back automatically. A fridge check costs about 3–5 US cents and counts for a week.

The server reads the key on each photo, so no restart is needed. A photo costs roughly 2–10 US cents. `state/` stays out of any repo, and on the Mac mini you add the key the same way. Refusal fallbacks are on (`fallbacks: "default"`), so a rare safety decline is retried on another model automatically.

## 5. Moving to the Mac mini

1. Copy the whole `~/Galds` folder to the Mac mini (including `state/`, which holds your plan, pantry, ratings and history).
2. On the Mac mini: install Node.js, `npm install`, `./scripts/install-service.sh`.
3. Install Tailscale, run the `serve` command above, and add the new address to the phones' home screens.
4. Recreate the two scheduled tasks in Claude on the Mac mini (the prompts are in `cowork/scheduled-tasks.md`), and pause them on the MacBook.
5. `./scripts/uninstall-service.sh` on the MacBook.

### Late week: food from tonight

When the Sunday order didn't happen, the app shows **No groceries for this week** at the top. It plans the days left until Sunday, suggests the earliest pickup (now + "Cart to pickup" minutes, never before 12:00), and includes tonight's dinner only if pickup plus a quick (under 30 min) dinner fits before "Latest dinner"; otherwise it suggests dinners from what's at home. Emergency basics (pasta, canned tomatoes, chickpeas, lentils, rice, frozen berries — only what the pantry lacks) can be added. It is a second order next to the regular week, with its own tab, list and Send button. Fresh spare packs from it (not raw meat) are counted against next week's list. The Mac also sends push reminders, once each, 08:00–21:00: nothing ordered for this week, next week not planned by Monday, planned but not sent by Thursday evening. Set `GALDS_NUDGES=0` to turn them off.

### Who fills the cart, and fallbacks

Send to Rimi shows the ways available right now: your shopping assistant by email, Claude on the Mac, or **Myself** — a checklist with the Latvian Rimi search term for each item that you tick off as you add them in the Rimi app. Ways that aren't set up are greyed out with the reason, and the next one down is preselected.

### Calendar links (Sync now)

Settings → **Calendar links** takes the iCal addresses of the roster, the partner's calendar and the personal calendar (Google Calendar: the calendar's settings → "Secret address in iCal format"). They are stored only on the Mac, in `state/calendars.json` (chmod 600), never sent to the phones. With them the week card gets **Sync now**, food-from-tonight orders use the real days, and the week card warns when the personal calendar has a duty the roster doesn't.

## Command line

```bash
npm run galds -- status          # the waiting order (regular week or food from tonight) and its status
npm run galds -- sync            # read the calendar links and plan next week
npm run galds -- bridge --tonight no   # plan a food-from-tonight order (--no-basics to skip emergency basics)
npm run galds -- status --slot main     # most commands take --slot main|bridge
npm run galds -- week            # which week Sunday's run will plan
npm run galds -- booked --from 14:00 --to 16:00   # record the booked pickup by hand
npm test                         # planner, roster rules, list format
npm run check-data               # recipe/product data rules (no seafood, units, categories)
npm run dev                      # development: app on :5173, needs `npm start` for the API
```
