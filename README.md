# Plateful

Plateful plans a week's dinners for one person, checks grocery costs against your budget, and builds a shopping list. Plans save automatically in your browser. The app opens without an account or database setup.

## Run locally

Use **Node.js 22.12 or later**. Open a terminal in the project folder and run:

```sh
npm ci
npm run dev
```

Open **http://127.0.0.1:3000**. Keep the terminal running and refresh the browser after editing files. Press **Ctrl+C** to stop. For a build without file watching, use `npm start`.

You can also open [Plateful.code-workspace](Plateful.code-workspace) in VS Code and press **Ctrl+Shift+B**.

## Deploy on Vercel

Connect this GitHub repository and deploy its root directory. The included [vercel.json](vercel.json) runs `npm run build`, serves `dist/`, and routes AI requests to a Node.js function. The planner needs no environment variables to open, save a week or use catalogue recipes.

See [the Vercel guide](docs/VERCEL.md) for deployment details.

## Generate a week with AI

Choose your budget, diet, allergies, ingredients at home, week dates and cooking nights. Add any food wishes, then click **Generate my week with AI**.

If prompted, paste your Gemini API key into the planner. Get a key from [Google AI Studio](https://aistudio.google.com/api-keys). **Remember on this device** is enabled by default, so the same browser reuses your key after a reload or a later visit. Use **Forget key** to remove it, or untick Remember to use it only for the open page. The key is stored separately from your meal plan and exports. It is sent to this website's server function, which calls Gemini.

For shared AI access without entering a key in the form, optionally set `GEMINI_API_KEY` in Vercel. For local use, copy [.env.ai.example](.env.ai.example) to `.env.ai` and add your key. Keys stay out of Git and the frontend bundle. See [AI setup](docs/AI.md) for details.

**Plan without AI** explicitly selects existing catalogue recipes. An AI failure keeps your current plan unchanged.

## Budget and prices

Weekly budgets range from **€35 to €100**, starting at €35. AI-generated groceries must cost **between your selected budget minus €3 and your budget**:

| Selected budget | AI grocery target |
| --- | --- |
| €35 | €32–35 |
| €83 | €80–83 |
| €100 | €97–100 |

Quantities are combined across the week before rounding up to whole packs. Ingredients marked at home cost zero. Prices are sample Barcelona prices from [the ingredient catalogue](src/data/catalogue.json), not live supermarket prices. Restaurant costs are excluded.

If the selected restrictions or cooking nights make the target impossible, the app asks you to adjust your choices. Empty weeks have no minimum spend. Explicit catalogue plans and manual edits can cost less; the summary marks a shortfall as **Below target**.

## Saving and export

The current plan, generated recipes and shopping progress are stored in this browser on this device. Other tabs on the same website can refresh the saved plan. A different browser, device or domain has separate data. Clearing site data deletes the saved copy.

Export the week or shopping list as **PDF**, **CSV**, **ICS** or text to keep or share a copy.

## Project structure

```text
public/             Page, startup fallback, styles and images
src/app.js          Navigation, editing and saving
src/data/           Priced ingredients and catalogue recipes
src/domain/         Planning, search, budgets and AI validation
src/services/       Browser storage and AI requests
src/ui/             Screens and interface components
src/features/       Exports and sharing
server/             Local HTTP server and Gemini integration
api/                Vercel function entry point
scripts/            Build and development tools
tests/              Unit and browser checks
docs/               Setup, AI, deployment and testing guides
```

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run locally and rebuild when source files change |
| `npm run build` | Create the frontend build in `dist/` |
| `npm start` | Build and run the local server |
| `npm test` | Check planning, pricing, AI, storage and API routing |
| `npm run test:browser` | Check the complete planner, shopping and exports |
| `npm run test:browser:ai` | Check full-week AI generation with controlled model output |
| `npm run test:browser:deployment` | Check startup without database settings and recovery from missing files |

Browser checks need Chromium; set `CHROMIUM` to its executable path. See [test details](docs/TESTING.md).
