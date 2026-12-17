# Testing

Use Node.js 22.12 or later.

```sh
npm test
```

Unit checks cover planning, combined search, whole-pack pricing, exports, all 66 selectable AI budget boundaries, real-price budget fitting, dietary restrictions, provider errors, Vercel request bodies, page-supplied keys, API routes and browser storage. They substitute provider responses and make no live Gemini requests.

Storage checks cover reload, idempotent retry, stale changes, shopping progress, invalid totals, quota failures, corrupt data protection, AI recipe imports and exclusion of provider keys from saved plans. Key-store checks cover persistence, temporary use, forgetting and storage failures.

For browser checks, leave `npm run dev` running and execute:

```sh
npm run test:browser
npm run test:browser:ai
npm run test:browser:deployment
```

Set `CHROMIUM` to your Chromium executable path. `TEST_URL` can override the default `http://127.0.0.1:3000`.

The full browser suite checks planning, filters, repeat confirmation, swap/exchange/undo, shopping edits, reload, history, PDF/CSV/ICS, clipboard, responsive layouts, storage failure/retry, cross-tab refresh and deletion. The AI suite substitutes model output but uses real browser storage: remembered keys survive reload and a new tab, Forget removes them, and meal plans exclude the key. Deployment checks confirm that startup, catalogue planning and reload work without config, Auth or Data API requests.

All browser checks use fresh isolated contexts, so they do not modify an existing visitor's saved plan. Native sharing, physical devices and assistive technology still need checks in their target environments.

## Verification on 2026-12-17

The production build, all five unit-test files and all three browser suites passed after removing database dependencies. A separate real Gemini check used a key entered in the planner: seven dinners at an €83 budget cost **€80.23**, within the €80–83 target. The same total and complete recipes survived reload and shopping navigation. The key was absent from the saved meal plan and API response, and the isolated test plan was deleted. The subsequent Remember option stores the key separately in browser storage when enabled.
