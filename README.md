# Galds

A weekly meal planner for a household with irregular shift work. Galds reads an airline pilot's duty roster and a partner's work calendar, works out who is home for breakfast, who needs a snack for the commute and how many people are eating dinner each day, plans the week's meals around that, and hands one grocery list to a Claude agent that fills a Rimi Drive (Latvian supermarket) cart in the browser. The user only reviews the plan on their phone, books the pickup slot and pays.

## What it does

- **Calendar-driven planning.** Roster events (check-ins, flights, standby, night duties) and the partner's shifts become a per-day count of breakfasts, commute snacks and dinners (`src/lib/roster.js`).
- **Meal planner.** Picks dinners, breakfasts and snacks from JSON recipe libraries with locks, ratings, history, less-waste ingredient overlap, batch-cooking blocks and dietary rules (`src/lib/planner.js`, `src/lib/diet.js`).
- **Shopping list.** Scales every recipe per day, merges ingredients, rounds to Rimi pack sizes, leaves out staples, pantry stock and fridge leftovers, and exports a fixed-format list for the cart agent (`src/lib/shopping.js`).
- **Agentic cart filling.** "Send to Rimi" starts Claude Code with Claude in Chrome on `cowork/fill-now.md`, which follows the Rimi skill in `cowork/rimi-weekly-cart/`. Scheduled Cowork tasks plan the week every Sunday and record the booked pickup in Google Calendar afterwards.
- **Photo input.** Recipe photos and fridge photos go to Claude for a structured draft recipe or a leftovers list (`server/scan.js`, `server/fridge.js`).
- **Phone app.** A Vite + React PWA served by a small Node server on a Mac and reached over Tailscale, with Web Push notifications.
- **Safety rules in code.** A household shellfish allergy is enforced by a validator that rejects fish and seafood ingredients in English and Latvian (`src/lib/validate.js`).

## Run it

```bash
npm install
npm test            # planner, roster rules, list format
npm run build       # checks the recipe data, then builds the app
npm start           # app + API on http://127.0.0.1:5174
```

Photo features need an Anthropic API key in `state/secrets.env` (never committed). [SETUP.md](SETUP.md) covers the full deployment (server as a launchd service, Tailscale, Cowork tasks, Gmail and push), and [CLAUDE.md](CLAUDE.md) documents the code layout, recipe format and the rules the data must follow.

## Layout

```
src/            React app, shared logic in src/lib, recipe and product data in src/data
server/         HTTP API, calendar sync, Claude calls, cart fill, email, push
scripts/        CLI used by the Cowork tasks, data checks, service install
cowork/         Rimi skill and the scheduled task prompts
tests/          node --test suites with a trimmed October 2026 roster
```
