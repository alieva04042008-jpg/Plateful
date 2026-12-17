# Testing

Use Node.js 22.12 or later.

```sh
npm test
```

Unit checks cover planning, combined search, whole-pack pricing, exports, all 66 selectable AI budget boundaries, real-price budget fitting, dietary restrictions, provider errors, Vercel request bodies, server-only credentials, API routes and browser storage. They substitute provider responses and make no live Gemini requests.

Storage checks cover reload, idempotent retry, stale changes, shopping progress, invalid totals, quota failures, corrupt data protection, AI recipe imports and exclusion of provider keys from saved plans.

For browser checks, leave `npm run dev` running and execute:

```sh
npm run test:browser
npm run test:browser:ai
npm run test:browser:deployment
```

Set `CHROMIUM` to your Chromium executable path. `TEST_URL` can override the default `http://127.0.0.1:3000`.

The full browser suite checks planning, filters, repeat confirmation, swap/exchange/undo, shopping edits, reload, history, PDF/CSV/ICS, clipboard, responsive layouts, storage failure/retry, cross-tab refresh and deletion. The AI suite substitutes model output but uses real browser storage: there are no customer key controls or credential headers, and returning visitors can create another plan without setup. Deployment checks confirm that startup, catalogue planning and reload work without config, Auth or Data API requests.

All browser checks use fresh isolated contexts, so they do not modify an existing visitor's saved plan. Native sharing, physical devices and assistive technology still need checks in their target environments.

## Verification on 2026-12-17

The production build and all five unit-test files passed with owner-managed credentials. Browser checks cover setup, generation, error handling, saved preferences, reload and returning visits without any customer key fields. Legacy browser keys are removed, visitor-supplied key headers are ignored, and temporary provider failures receive a bounded retry. Controlled provider responses do not verify a deployment's live connection; run a real plan on the deployed site after configuring its private environment variable.
