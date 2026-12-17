# Deploy Plateful on Vercel

Vercel serves the built application from `dist/` and runs the configuration and AI endpoints through `api/index.js`. The database must be a hosted Supabase project. The local PostgreSQL database on your computer does not run inside Vercel.

## 1. Prepare Supabase

If you do not have a hosted project, create one in [Supabase](https://supabase.com/dashboard). Follow [Connect a hosted Supabase project](SETUP.md#connect-a-hosted-supabase-project) to install the schema, seed data and migrations and enable **Allow anonymous sign-ins**.

In Supabase Authentication URL Configuration, set the Site URL to your production address, for example `https://plateful-black.vercel.app`. Copy the project URL and **publishable key** from the project's connection/API settings. A legacy `anon` key is also supported through `SUPABASE_ANON_KEY`. Keep secret and service-role keys out of browser configuration.

## 2. Add Vercel environment variables

Open your Vercel project → **Settings → Environment Variables**. Add the values for **Production**, and for **Preview** if you use preview deployments:

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Your hosted project URL, such as `https://YOUR_PROJECT_REF.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Your Supabase `sb_publishable_…` key |
| `GEMINI_API_KEY` | Your Gemini API key, entered directly in Vercel |
| `GEMINI_MODEL` | Optional; defaults to `gemini-3.5-flash-lite` |

The Supabase URL and publishable key are returned by `/config.json` for browser authentication. The Gemini key stays in the server function. Local `.env`, `.env.ai`, database files and caches are excluded from uploads; setting a key locally does not configure Vercel.

## 3. Deploy the repository root

Connect the `Plateful` GitHub repository and use the repository root as the **Root Directory**, leaving that field empty or set to `.`. The committed `vercel.json` supplies these settings:

| Setting | Value |
| --- | --- |
| Framework Preset | Other |
| Install Command | `npm ci` |
| Build Command | `npm run build` |
| Output Directory | `dist` |

Choose a supported Node.js version of **22 or later**. Vercel builds the JavaScript bundle, serves `dist/` and deploys a shared Node.js function for `/config.json`, `/api/ai/status` and `/api/ai/generate`. Fluid compute and a 180-second function duration are configured for AI generation. It does not run Docker or `npm run dev:native`.

After saving environment variables or changing build settings, open **Deployments → Redeploy**. With the GitHub integration connected, a new commit on `main` also triggers deployment.

## 4. Verify the deployment

- `/app.js` and `/bootstrap.js` should return JavaScript, and the initial screen should advance to the budget form.
- `/config.json` should return JSON with your hosted Supabase URL and public key. If settings are missing, it returns a clear setup error instead of using a local database.
- `/api/ai/status` should return JSON with `configured: true` when the Gemini key is set.
- Generate a week, wait for **Saved**, then refresh to check that the plan is restored from Supabase.

If the page remains on **Loading your planner…** in an older deployment, check the build output: publishing `public/` alone omits the generated `/app.js` bundle. Serving static files alone also omits the configuration and AI APIs. Redeploy with the repository's `vercel.json`.

If the app reports that anonymous sign-ins are disabled, enable them in Supabase. If it reports missing tables or catalogue data, apply the schema, seed and migrations. AI quota messages come from the provider. The app's in-memory request limit is per running function instance on Vercel, rather than a global quota across all instances.

Implementation references: [Vercel Node.js functions](https://vercel.com/docs/functions/runtimes/node-js), [project configuration](https://vercel.com/docs/project-configuration/vercel-json), and [function duration](https://vercel.com/docs/functions/configuring-functions/duration).
