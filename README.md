# Plateful

Plateful is a weekly dinner planner for one person. Generate recipes that match your budget and food preferences, get a shopping list priced by whole packs, save your plan with Supabase, and export it as a PDF, CSV or calendar file.

The weekly budget ranges from **€35 to €100**, with €35 selected by default. **Generate my week with AI** creates the entire week's dinners with Gemini, using your budget, diet, allergies, pantry ingredients, dates, dinner schedule and food wishes. The server checks dietary restrictions and calculates the combined cost of whole grocery packs.

For AI planning, the selected amount is a spending target: groceries must cost **between your budget minus €3 and your budget**. For example, €83 means €80–83, €35 means €32–35, and €100 means €97–100. If your restrictions, pantry ingredients or number of cooking nights make that target impossible with dinner portions, the app asks you to adjust your choices. A week without cooking nights has no minimum spend. Prices are sample Barcelona catalogue prices, rounded up to whole packs; restaurant costs are excluded.

## AI setup

Create an API key in [Google AI Studio](https://aistudio.google.com/api-keys). Copy [.env.ai.example](.env.ai.example) to `.env.ai` and fill in `GEMINI_API_KEY`. Complete the three setup steps in the app, then click **Generate my week with AI**. The API key stays on the server. See [the AI setup guide](docs/AI.md) (in Russian) for detailed instructions and free-tier information.

Use **Regenerate AI week** to generate a new version of an existing plan. Your preferences and food wishes are saved with the plan and reused when you regenerate it.

To choose from existing recipes, explicitly select **Plan without AI**. Catalogue plans may cost less than the spending target. An AI error leaves your current plan unchanged and does not automatically generate a catalogue plan.

## Quick start

Open the project folder in your editor and run all commands from the directory containing `package.json`.

You need **Node.js 22.12 or later** and **Docker with Compose v2**. If you use nvm, run `nvm install` and `nvm use` to select the version in `.nvmrc`. For Linux / WSL without Docker, follow the instructions below.

```sh
npm ci
npm run dev
```

Open **http://127.0.0.1:3000**. The first run prepares the local database and loads 20 catalogue recipes. Keep the terminal running. JavaScript and static assets rebuild automatically when you edit them; refresh your browser to see the changes.

To stop the app, press **Ctrl+C**, then run `npm stop`. Your database remains in the Docker volume.

You can also open [Plateful.code-workspace](Plateful.code-workspace) in VS Code and start the project with **Ctrl+Shift+B**. See [the VS Code guide](docs/START.md) (in Russian) for more details.

### Linux / WSL without Docker

With Node.js 22.12 or later, you can run PostgreSQL, Supabase Auth and PostgREST as native local processes:

```sh
npm ci
npm run dev:native
```

Open **http://127.0.0.1:3000**. On the first run, the official Auth and PostgREST binaries are downloaded to `.cache/native/`. PostgreSQL is included in the project dependencies. This mode supports Linux x64 and WSL.

The database is stored in `.local/postgres/`, logs in `.local/logs/`, and configuration in `.env`. These files are excluded from Git. Press **Ctrl+C** in the terminal to stop all processes. The next `npm run dev:native` reuses the saved database. Docker and native modes use separate databases and should be run one at a time.

## Project structure

```text
Plateful/
├── public/
│   ├── index.html          # Page markup and logo
│   ├── bootstrap.js        # Startup and missing-bundle recovery
│   ├── styles/             # Base styles and responsive layouts
│   └── assets/             # Cover photograph and icon
├── src/
│   ├── app.js              # Startup, navigation and user actions
│   ├── domain/             # Meal planning, budgets and AI validation
│   ├── services/           # Supabase and AI server requests
│   ├── ui/views.js         # Screens and interface components
│   └── features/exports.js # Plan exports and sharing
├── api/                   # Vercel server function entry point
├── server/                # HTTP server, API gateway and Gemini integration
├── scripts/               # Build and development tools
├── supabase/              # SQL schema, migrations, seed data and demo queries
├── local/                 # Local database setup and native services
├── tests/
│   ├── unit/               # Logic checks without a running database
│   ├── integration/        # Database writes, access control and transactions
│   ├── e2e/                # Browser checks
│   └── fixtures/           # Catalogue snapshot and sample AI response
├── docs/                  # Setup, walkthroughs and test results
├── compose.yaml           # PostgreSQL, Supabase Auth and PostgREST containers
├── vercel.json            # Vercel build output, routes and function settings
└── package.json           # Dependencies and commands
```

Build output is generated in `dist/`; installed dependencies are stored in `node_modules/`. Edit the application source in `src/` and `public/`.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local Docker database and rebuild the app when files change |
| `npm run dev:native` | Run PostgreSQL, Supabase services and the app without Docker on Linux / WSL |
| `npm run dev:hosted` | Rebuild the app when files change, using configured hosted Supabase |
| `npm run local` | Start the local Docker database, build the app and run the server |
| `npm run build` | Create a clean build in `dist/`; no database connection is required |
| `npm start` | Build and serve the app with an already configured local or hosted database |
| `npm stop` | Stop the Docker containers while keeping their data |
| `npm test` | Check planning, search, pack pricing, exports, AI validation and budget fitting without Docker |
| `npm run test:integration` | Check the running local database, transactions and user isolation |
| `npm run test:browser` | Run browser checks with the local database and Chromium |
| `npm run test:browser:ai` | Check full-week AI planning, preferences, shopping and saving with a controlled model response |
| `npm run test:browser:deployment` | Check missing app files, deployment settings and recovery from startup errors |

For integration and browser checks, first start `npm run local` or `npm run dev:native` in a separate terminal. Use the `CHROMIUM` environment variable to set the browser executable path.

## Hosted Supabase

Docker is not required when using your own Supabase project. Run the SQL setup files, enable anonymous sign-in, and fill in `.env.hosted` using [.env.hosted.example](.env.hosted.example). Follow [the hosted Supabase setup guide](docs/SETUP.md#connect-a-hosted-supabase-project) for the full steps.

After setup, use `npm start` or `npm run dev:hosted`. In local mode, `.env` is generated automatically. Environment files are excluded from Git; the example templates are included.

## Deploy on Vercel

Deploy the repository root with the included `vercel.json`. It builds the app with `npm run build`, serves `dist/`, and routes configuration and AI requests to a Node.js function. In Vercel, set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `GEMINI_API_KEY`, then redeploy. You need a hosted Supabase project with the SQL setup and anonymous sign-ins enabled; your local database and `.env` files are not uploaded. Follow [the Vercel deployment guide](docs/VERCEL.md) for all steps and troubleshooting.

Further reading: [presentation walkthrough](docs/DEMO.md) and [test results](docs/TESTING.md).
