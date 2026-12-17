# Testing

## Current commands

`npm test` runs nineteen planner, export, AI, budget-fitting and deployment test groups using `tests/fixtures/catalogue.json` and a captured AI menu in `tests/fixtures/ai-week.json`. It needs no Docker, Gemini key or running server. The catalogue fixture is a snapshot of the supplied `supabase/seed.sql`; keep it in sync when changing the catalogue.

For live database checks, run `npm run test:integration`. For browser checks, run `npm run test:browser`. Both require the local stack described below.

## Verification after reorganization — 2026-12-17

Checked with Node.js 22.24.0:

- Dependency installation from the existing lockfile and production build passed.
- All four planner/export test groups passed: scheduling and budgets, combined search, whole-pack quantities and checkboxes, and CSV/calendar/text exports.
- HTTP checks passed for the page, styles, photograph, icon, bundled modules and public configuration. Private source, environment and SQL paths returned 404.
- The development server served source maps and automatically copied new/edited public assets and removed deleted ones.
- Documentation links and JSON configuration files were validated.

The initial HTTP checks used a temporary local configuration, which was removed after testing.

The subsequent launch used `npm run dev:native`: PostgreSQL 16.16, Supabase Auth v2.186.0 and PostgREST v13.0.7 ran as local processes without Docker. All three database integration groups passed against that stack, including the 20/21/98 shared catalogue counts, plan creation/read/update/delete, idempotent retries, revision conflicts, transactional rollback, €100 budgets and private AI recipe ownership. AI provider and validation checks use controlled model responses; a real Gemini request requires an API key.

The full-week AI browser suite passed with Chromium Headless Shell 160.0.8195.19: the primary generation action sent every selected preference, including a chosen Monday, vegan diet, peanut allergy, pantry, seven day statuses and saved food wishes. It created five new private dinners, retained eating-out/unplanned days, checked one combined basket, saved and reloaded the full plan, and restored preferences for editing/regeneration. Missing-key and budget errors did not generate catalogue meals. Setup and summary widths 320/390/1366 px passed. The AI browser suite substitutes only the model response and configuration status; no real Gemini request was made.

All ten catalogue regression checkpoints also passed using the explicit **Plan without AI** choice. The primary action handled an all-unplanned week without requesting a model. Database checks confirmed that saved food wishes are restored and values over 500 characters are rejected without changing the saved plan.

## Earlier live Gemini verification with a budget ceiling — 2026-12-17

A separate browser session used a real Gemini 3.5 Flash-Lite response with no model or status substitutes. Its selections were a €100 budget, vegan diet, peanut allergy, olive oil/salt/carrots at home, five cooking nights including two quick dinners, one eating-out night, one unplanned night and food wishes for variety.

Gemini generated all five dinners. The application validated the whole-pack basket at **€18.98**, saved the complete week to PostgreSQL, restored it after reload and displayed the same shopping total. The temporary test plan was deleted; existing user plans were not modified. These costs use the supplied sample catalogue prices.

This check preceded the spending-target change below. Under the current rule an active €100 AI week must cost €97–100; the earlier €18.98 result would be rejected.

The provider compatibility fix updates the default model to `gemini-3.5-flash-lite` and keeps its output grammar small. Exact quantities, lengths, day coverage, dietary rules and prices remain enforced by server validation. Unit checks cover an unavailable model returning a clear configuration error.

## Budget range verification — 2026-12-17

New plans start at €35 and allow €35–€100. Unit checks cover AI rejection below €35, acceptance at €35 and the new default. Database checks reject a changed €34.99 limit and accept €35 and €100. Browser checks cover both input/slider minimums, the decrease button at €35, manual values below the minimum, full AI planning and catalogue workflows. The live validation migration was checked against a fingerprint of all saved plans and left them unchanged. Existing lower saved limits can retain shopping progress; editing or regenerating proposes at least €35.

## Spending-target verification — 2026-12-17

Every integer budget from €35 through €100 now has a strict minimum of budget minus €3 and a maximum of budget. Unit checks accept both exact boundaries and reject one cent outside them, including the reported €83/€34.44 mismatch. Ingredient allocation uses the unchanged sample catalogue to fit €35, €50, €60, €83 and €100. Checks cover pantry items, extra purchases, excluded ingredients, inactive days, impossible combinations and fresh AI instructions for the exact allocated quantities.

A real Gemini browser check generated seven dinners for **€80.82** with a €83 selection, then saved and reloaded the same shopping total. A separate real check with the final allocation search generated seven dinners for **€98.49** at €100; reload and shopping totals agreed, and its temporary plan was deleted. Both sessions used unrestricted food choices with olive oil and salt at home. Existing user plans were not changed.

The controlled AI browser suite checks the €35/€83/€100 target labels, rejects a failed generation, then saves and reloads a vegan five-dinner menu within €32–35 at €35. Small-screen setup and generation summaries remain checked.

## Vercel deployment checks — 2026-12-17

The original production deployment served the HTML shell, while `/app.js`, `/config.json` and `/api/ai/status` returned 404. The repository now explicitly builds to `dist/` and routes configuration and AI requests through a shared Vercel function. Build output contains the application bundle and startup fallback. The selected `vercel.json` values were checked against Vercel's official configuration schema.

Unit checks passed for public hosted configuration, rejection of secret/service-role keys, missing environment settings, routing, HTTP methods, Vercel's parsed JSON bodies and body-size/error handling. Browser checks passed for missing JavaScript with reload recovery, missing hosted settings with retry recovery, and a missing configuration API without a permanent spinner. The full AI week browser suite passed after these changes. Cloud database provisioning and environment values must be verified in the target Vercel/Supabase accounts; local checks do not establish that production is configured.

Run the failure/recovery browser checks with `npm run test:browser:deployment` against the local stack. They simulate missing production files/settings without changing saved user plans.

## Historical results from the supplied application

The results below were included with the supplied application. They describe its earlier release, not verification of the reorganized checkout. That release was exercised against a new local Docker database using PostgreSQL 16.16, Supabase Auth v2.186.0, PostgREST v13.0.7, Node.js 24.22.3 and Chromium 156 on Linux. Its report records six passing Node test groups and ten browser checkpoints.

## Reproduce the checks

Start the local stack with `npm ci` and `npm run local`. Leave that terminal running. In a second terminal in the same project directory, run the following commands.

```sh
npm test
npm run test:integration
npm run test:browser
npm run test:browser:ai
```

The browser test uses Playwright Core with Chromium at `/usr/bin/chromium`. On other systems set the `CHROMIUM` environment variable to the location of Chrome or Chromium before running the browser test. For a different local app port set `TEST_URL` to its full loopback URL. Set `CAPTURE_DIR` to retain the sample downloads.

The tests create isolated anonymous accounts through the local Auth API. They delete their test plans. They refuse a hosted configuration. Test Auth accounts remain in the local database. Running many tests in quick succession can reach the anonymous sign-in rate limit.

## Results

| Scenario | Result | Evidence |
| --- | --- | --- |
| New database and seed | Pass | A second clean installation started with a new Docker volume. The catalogue contained 20 recipes, 21 ingredients and 98 relationships. |
| Weekly budget | Pass | €10, €25 and €60 across all three diets with allergy exclusions. Generated totals were within budget. |
| Flexible schedule | Pass | Quick, eating-out, open and cook statuses survived saves. Zero dinners produced €0.00 and an empty shopping list. |
| Name and ingredient search | Pass | Mixed-case pasta, spinach, carrots, almonds and canned tuna returned eligible results. |
| Combined filters | Pass | Vegan, vegetarian, strict time limits, pantry, cost, remaining budget and unplanned recipes were combined. Exact euro change was tested separately. |
| No results and clear | Pass | Unmatched input produced the empty state. Clearing removed search criteria while keeping allergies. |
| Allergy and diet enforcement | Pass | Client filters and generation excluded restricted recipes. A direct RPC with a conflicting fish recipe was rejected and the old revision remained. |
| In-place replacement | Pass | Seven rows remained visible in the document, no replacement modal opened, and search text survived switching target days. |
| Repetition, exchange and undo | Pass | A repeat required confirmation. Undo restored the original day. Exchanges kept the total unchanged. |
| Packages and shared ingredients | Pass | Two 200 g requirements shared one 400 g pack. The third required a second pack. Only the changed pack count lost its check. |
| Shopping edits | Pass | Manual add, remove, undo, pantry transfer, restoration, category grouping and checked state were exercised. |
| Reload and navigation | Pass | A refreshed list kept checked tuna and custom items. Browser back and forward retained progress. A new tab refreshed from the database on focus. |
| Plan CRUD and isolation | Pass | Create, retrieve, update, conflict detection, duplicate write retry and delete passed. A second identity could neither read nor change the first plan. Deletion cleared both child tables. |
| Transaction integrity | Pass | An incorrect total and an incompatible meal both rolled back. The demonstration SQL reproduced the displayed €7.54 total. |
| Downloaded exports | Pass | Both screens produced PDF, CSV and ICS files. PDF titles and pages were parsed and extracted text checked. Week ICS contained seven events and shopping ICS contained one. Date rollover and UTF-8 line folding passed. |
| Clipboard | Pass | Chromium clipboard readback contained the current amount and the correct week or shopping content. |
| Responsive layouts | Pass | Checks covered widths 320, 375, 390, 768, 820, 1024 and 1440 px, a mobile replacement, the sticky button and horizontal overflow. Additional touch emulation and screenshot review covered onboarding and the picker. |
| Keyboard | Pass for tested paths | Escape closed the search and export interfaces. Native controls and focus styling were reviewed. |
| Connection failures | Pass | Browser request interruption exercised load and save errors. Separately, the PostgREST service was stopped mid-edit. Retry after restart and reload restored the €7.54 week. |
| Dependencies | Pass | The npm production dependency audit reported zero known vulnerabilities at the time of testing. |

## Checks still requiring the target environment

- **Hosted Supabase.** Local Auth, PostgreSQL and the Data API were tested. No external project was provisioned or changed. After configuring a hosted project, repeat [the presentation walkthrough](DEMO.md) and check row visibility in two browser profiles.
- **Native sharing.** On a supported phone over HTTPS, open **Export & Share → Share on device** on each screen. Verify the proposed content and cancel the sheet. No native share destination was invoked in headless Chromium.
- **Physical phones and assistive technology.** Responsive Chromium tests are emulation. Test mobile Safari, physical Android devices, a screen reader and the target calendar app before a public launch. No formal accessibility audit or native calendar import was performed.
