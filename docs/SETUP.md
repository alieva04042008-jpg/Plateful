# Plateful

Plateful plans up to seven dinners for one person, prices whole packs and builds a shopping list. The original photograph, logo, Georgia typography, warm palette, three-step setup, recipe instructions and budget search came from the supplied Plateful.html.

The app runs on Node with Supabase Auth, PostgREST and PostgreSQL. The local option starts these services with Docker. The hosted option connects to a Supabase project. Both use the same schema and browser code.

On Linux x64 / WSL, `npm run dev:native` runs the same local services without Docker. See [the native startup guide](../README.md#linux--wsl-without-docker). It keeps its PostgreSQL database in `.local/postgres/`, separate from the Docker volume.

[Presentation walkthrough](DEMO.md) · [Test results](TESTING.md) · [Schema](../supabase/schema.sql) · [Seed data](../supabase/seed.sql)

For deployment to Vercel, use [the Vercel guide](VERCEL.md). It covers the built frontend, server function, hosted Supabase and environment variables.

## Run locally

Use Node.js 22.12 or later, npm and a running Docker installation with Compose v2 supporting `up --wait`. Use a current browser. There is no Supabase account or paid service requirement for the local demo.

1. Unzip the download. Open a terminal in the `Plateful` directory containing `package.json`.
2. Run the following commands. The first run downloads npm dependencies and three container images.

```sh
npm ci
npm run local
```

3. Once the server reports port 3000, open **http://127.0.0.1:3000**. Keep the terminal running. Use this same address when returning to the app so the browser can restore its anonymous session.
4. Configure Gemini using [AI setup](AI.md), choose a budget, preferences and evenings, then click **Generate my week with AI** and wait for **Saved**. To explicitly use existing recipes without a model, open **Plan without AI → Generate from saved recipes**. Reload to retrieve the week from PostgreSQL.

Start the app again with `npm run local`. To stop it, press Ctrl+C in the terminal and run `npm stop`. The database lives in the Docker volume `plateful_data`. Keep the generated `.env` with that installation. Do not share the file or delete the volume if you want to keep your data.

### What starts

| Component | Purpose |
| --- | --- |
| `local/start.mjs` | Generates private local credentials, starts PostgreSQL, prepares roles, waits for Supabase Auth migrations, installs the schema and catalogue on first run, and refreshes the API schema cache. |
| `postgres:16-alpine` | Stores the catalogue, active weeks, preferences, assignments and shopping items. It has no published host port. |
| `supabase/gotrue:v2.186.0` | Provides Supabase anonymous sign-in and token refresh on loopback port 55321. |
| `postgrest/postgrest:v13.0.7` | Exposes the public schema through the authenticated Data API on loopback port 55322. |
| `server/index.mjs` | Serves the bundled application on 127.0.0.1 port 3000 and forwards local Auth and Data API requests. |
| `src/services/db.js` | Uses the Supabase JavaScript client with the current user's access token. |

The browser needs the HTTP server. Opening `public/index.html` as a file skips authentication, the build and the API. Use `npm run dev` to rebuild source and public files automatically, then refresh the browser. The hosted equivalent is `npm run dev:hosted`. Alternatively run `npm run build` after edits, or restart with `npm run local`.

## Connect a hosted Supabase project

Use a fresh project or a dedicated empty development database. The SQL files create new objects and insert fixed catalogue IDs. Run them once in order.

1. Create a Supabase project. In **Authentication → Providers** (or **Sign In / Providers**), enable **Allow anonymous sign-ins** and save. Leave sign-ups enabled.
2. Open **SQL Editor → New query**. Run the contents of [supabase/schema.sql](../supabase/schema.sql). In a second query run [supabase/seed.sql](../supabase/seed.sql), then run the files in [supabase/migrations/](../supabase/migrations/) in filename order. Hosted Supabase already supplies the Auth schema and roles. Only local startup uses `local/bootstrap.sql`.
3. In the project's Data API settings, enable the Data API and ensure `public` is exposed. With the default schema settings no changes are needed.
4. Copy the project URL from **Connect** or **Project Settings → Data API** and the **publishable** key from **Project Settings → API Keys**. Use an `sb_publishable_` key. The server validates this format. Never put a secret key, service-role key, database password or signing secret into browser configuration.
5. In the project directory, copy `.env.hosted.example` to `.env.hosted`. Replace both values, keeping the URL free of a trailing slash.

```dotenv
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
```

6. Run `npm ci` if you have not installed dependencies. Stop any previous app server. Start the hosted configuration with `npm start`. Visit http://127.0.0.1:3000 and generate a plan. The Data API and Auth calls now go directly to the configured project.
7. Verify the three catalogue counts in SQL Editor. Expect **20 recipes, 21 ingredients and 98 relationships**.

```sql
select (select count(*) from public.recipes) as recipes,
       (select count(*) from public.ingredients) as ingredients,
       (select count(*) from public.recipe_ingredients) as links;
```

To switch back to local mode, move `.env.hosted` outside the project and run `npm run local`. Hosted and local sessions and databases are separate. The distribution contains no credentials.

### Configuration reference

| Variable | Where used | Value |
| --- | --- | --- |
| `DB_PASSWORD`, `AUTH_PASSWORD`, `REST_PASSWORD`, `JWT_SECRET` | Local `.env` only | Automatically generated 32-byte random values. Compose passes each service only the credentials it needs. |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | `.env.hosted` | Project URL and browser-safe key, read by the server at startup. |
| `HOST`, `PORT` | Optional process environment | Defaults to `127.0.0.1` and `3000`. Use HTTPS for a remote deployment. |
| `CHROMIUM`, `TEST_URL` | Optional test environment | Browser executable path and local base URL. |

For a public deployment, use HTTPS and configure anonymous sign-in rate limits and abuse protection in Supabase. If enabling CAPTCHA, add the provider's challenge and pass its token to `signInAnonymously` before requiring it. Decide on a retention period for abandoned anonymous accounts before collecting customer data.

## What changed

- **Budget.** The range is €35–€100, starting at €35 for new plans. AI generation treats the selection as a spending target: groceries must cost between budget minus €3 and budget, so €83 means €80–83. The server checks actual pack prices and requests revised recipes if needed. Impossible combinations produce an error. Empty dinner weeks have no minimum spend. Existing plans retain their contents; use **Regenerate AI week** to apply the target. Manual edits and catalogue plans can cost less, with **Below target** shown in the summary. Existing saved limits and shopping progress are retained; editing or regenerating an older lower-budget plan starts the budget selection at €35. New or changed limits are checked in the database. Prices are the original sample Barcelona prices.
- **AI week.** The primary action generates the entire week's dinners with Gemini using every chosen setting, including dates, schedule and saved food wishes. The server validates restrictions and the combined whole-pack cost before storing private recipes. See [AI setup](AI.md). A free-tier API key is required; no key is shipped with the project.
- **Planning.** Choose any number of dinners, including zero. Quick meals take at most 20 minutes. Use the day menu to remove or add a meal. Selecting a recipe opens its ingredients and instructions. The search panel sits beside the week or expands below the selected day on smaller screens. Exchange moves both the dinner and its scheduling status. Undo restores the previous change, including shopping progress.
- **Search.** Type a name, ingredient, diet, `15 min`, `under 30 min` or a signed amount such as `+€2.35`. Select filters together or set a maximum added cost. The two “Under” time filters use strict limits. The pantry filter looks for a selected ingredient beyond oil and salt, which occur in every recipe. **Clear filters** preserves the underlying diet, allergies and quick-day restriction.
- **Alternatives.** Results show cooking time, whole-shop cost change and planned days. Over-budget choices are disabled. Repeats require a second click. **Edit plan → Update my week with AI** generates a new complete week using the updated selections. The original catalogue planner is available under **Plan without AI**, where applying choices favors existing compatible meals and **Generate fresh catalogue plan** starts the deterministic selection again.
- **Shopping.** Required quantities combine before rounding. Checks stay when the number of packs stays the same. The house icon marks the ingredient available for the week. The × button removes a manual quantity first. Removing a recipe requirement keeps a visible reminder and a Restore action. Use the catalogue names in **Add item** for automatic pack pricing. Custom items use your quantity and price. Manually added groceries can take the estimate over budget, which the summary flags.
- **Navigation and export.** Browser back and forward keep the working plan. The main action sits at bottom right on desktop and stays at the bottom on mobile. **Export & Share** works independently on both screens. PDF, CSV, ICS, text and browser-supported native sharing use the current screen's data, including pending edits. The calendar uses the selected Monday and local calendar dates. The seven all-day dinner events include open and eating-out labels and do not block availability. The shopping calendar contains a single Monday list event.

## Data flow and ownership

The browser reads `recipes` with nested `recipe_ingredients` and loads `ingredients` from PostgreSQL. Search runs over this small live catalogue in memory. All proposed dinners pass through the same eligibility checks as generation. The original meal search now skips inactive slots and also keeps some low-cost combinations during its search.

```
auth.users 1 ── 0..1 meal_plans
                       ├── 7 meal_plan_entries ── 0..1 recipes
                       └── * shopping_list_items ── 0..1 ingredients
recipes 1 ── * recipe_ingredients * ── 1 ingredients
```

Each anonymous user owns **one active Monday–Sunday week**. Completed settings save with the plan. Unsubmitted onboarding edits are temporary. Supabase stores the session in browser storage. Clearing site data, switching browser profiles or using a different origin loses access to that anonymous identity. The old file's browser-only saved week is not automatically transferred across origins.

The database grants authenticated users read access to the shared catalogue, their own generated recipes and their own plan and children. Direct browser table writes are revoked. The write functions use an empty search path and take ownership from `auth.uid()`. A user cannot supply a different owner or use another user's private recipe. Anonymous Supabase users receive the authenticated database role after sign-in.

`save_week` saves settings, validates restrictions, writes the seven entries and rebuilds the shopping rows in a single transaction. It recomputes quantities and prices from the ingredient join, then rejects the write if the calculated total differs from the client. A failed operation rolls back the entire change. The client queues rapid edits, uses a unique write ID for retries and checks the revision to prevent stale overwrites. `delete_week` verifies ownership and revision. Foreign keys cascade deletion to both sets of child rows.

The browser checks for a newer plan revision on focus and every 20 seconds while the planner is visible and idle. Catalogue changes are read on reload. Manage catalogue changes through trusted SQL and maintain matching dietary labels and allergen metadata. Always check ingredient labels for traces and other allergens.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Docker cannot start | Start Docker, run `docker compose version`, then check that ports 3000, 55321 and 55322 are free. Use `docker compose ps` and `docker compose logs auth rest db` to inspect the local stack. |
| Planner cannot load | Check the database services, anonymous sign-ins, Data API, schema and seed. Click **Try again**. An empty catalogue is an error. |
| Unsaved changes | Keep the tab open, restore connectivity and use **Retry**. Wait for **Saved** before closing. Pending edits live in memory. |
| Another tab changed the week | The conflict message offers **Load saved version**. Export your current work first if you need a record of the unsaved changes. |
| No matching recipe | Clear filters or change the dinner type. Dietary and allergy restrictions remain in effect. |
| Clipboard or native share is unavailable | Use localhost or HTTPS. Copy from the selectable text fallback or download a file. Native share only appears where supported. |

## Source guide

- `public/index.html` contains the page shell and header. `public/assets/` contains the original artwork; `public/styles/` contains base CSS and responsive additions.
- `src/domain/planner.js` handles scheduling, combined packs, restrictions, pricing and search.
- `src/app.js` coordinates changes, navigation, undo, retries and synchronization. `src/ui/views.js` renders the setup, planner, recipe picker and shopping list.
- `src/features/exports.js` creates files and sharing text. PDF generation loads pdf-lib only when requested.
- `supabase/` contains schema, seed and read-only demonstration queries. `local/` contains the local startup and role bootstrap.
- `server/` serves the built app and proxies local API calls. `scripts/` contains build and development commands.
- `tests/unit/` runs the existing pure planner assertions against `tests/fixtures/catalogue.json`, a snapshot of the supplied SQL seed. Update that fixture alongside catalogue changes. `tests/integration/` and `tests/e2e/` contain the live database and Chromium tests. See [TESTING.md](TESTING.md) for reproduction steps and limits.
