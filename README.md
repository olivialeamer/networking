# Budget-First Grocery Planner

BMIS 235 final project by Olivia Leamer. A grocery list planner for college students on a tight weekly budget.

Live site: https://networking.oleamer.workers.dev

## How it's built

- `public/` – the website (plain HTML, CSS and JavaScript, no build step).
- `src/worker.js` – a small Cloudflare Worker that handles `/api/*` requests and calls Cloudflare Workers AI.
- `wrangler.jsonc` – Cloudflare configuration. Workers AI is connected through a binding, so there is no API key anywhere in this repo.

Cloudflare deploys the `main` branch automatically.

## Data and privacy

Profiles, dislikes, saved lists and receipt checks are stored only in the visitor's own browser (localStorage). There are no accounts and no database.
