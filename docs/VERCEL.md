# Deploy on Vercel

1. Import the Plateful GitHub repository in Vercel and deploy the repository root.
2. Use **Other** as the framework preset if asked. The included `vercel.json` sets `npm ci`, `npm run build`, and the `dist` output directory.
3. Open the deployed site. The budget form and browser saving work immediately, without a database or environment variables.
4. For AI, paste a Gemini API key into the planner once and leave **Remember on this device** checked. The same browser remembers it for future visits. No Vercel settings change is needed for this option.

If you prefer shared AI access, optionally add `GEMINI_API_KEY` under **Settings → Environment Variables** and redeploy. `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`.

Remembered keys are stored in the current browser, separately from the meal plan. **Forget key** removes the remembered key. Unticking Remember keeps it only in page memory. The server forwards it to Gemini and returns validated recipes; it does not return the key in API responses. An environment key is held by the server function.

The deployed app serves its compiled frontend from `dist/`. `/api/ai/status` reports whether a server key is configured; `configured: false` is normal when visitors provide their own keys. `/api/ai/generate` accepts the selected preferences and returns all validated dinners and their combined grocery cost. The function duration is configured at 180 seconds.

Plans and recipes are saved in the current browser. No registration, SQL migration or separate database is required. Existing database environment variables are unused.

If an older deployment remains visible, check that Vercel built the latest commit on `main`, that the Root Directory is the repository root, and that the output directory is `dist`. Redeploy if necessary. A missing JavaScript bundle now shows a reload message rather than an endless loading screen.

For local development, follow [the README](../README.md). For AI details, see [AI setup](AI.md).
