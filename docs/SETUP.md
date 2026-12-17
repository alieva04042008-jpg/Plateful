# Setup

Install Node.js 22.12 or later. In the project folder run:

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000 and keep the terminal running. Press Ctrl+C to stop. Restart with `npm run dev`.

The catalogue and prices are bundled with the app, and plans save in browser storage. There is no database setup or sign-in step. The app works with catalogue recipes without a provider key. For AI, enter a Gemini key in the planner or configure an optional server key as described in [AI setup](AI.md).

Use [the Vercel guide](VERCEL.md) to publish the same application. Browser data is separate for each browser, device and website origin. Export a plan to keep a copy outside site storage.

See [the README](../README.md) for commands, [the walkthrough](DEMO.md) for a demonstration, and [testing](TESTING.md) for checks.
