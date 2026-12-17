# Owner setup on Vercel

1. Import the Plateful GitHub repository and deploy the repository root. `vercel.json` supplies `npm ci`, `npm run build`, and the `dist` output directory.
2. In your project's **Settings → Environment Variables**, set **GEMINI_API_KEY** to the owner's Gemini key for **Production**. Keep the key out of source code and frontend variables.
3. Create a new production deployment after setting the key. `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`.
4. Open the public site in a new browser session and create a plan without entering any credentials. Verify the complete week, grocery total and saved plan after reload.

Customers only choose their food preferences and budget. There are no connection settings or access-key fields anywhere in the public planner. The server uses its own private environment variable and ignores keys supplied by browser requests.

`/api/ai/status` reports whether an owner key is configured; `configured: false` means production setup is incomplete. It does not expose the key. Real generation must also be tested because the presence of a variable does not verify provider availability.

Plans and recipes are stored in the visitor's browser. No registration or separate database is required. `/api/ai/generate` creates all selected dinners and checks their actual whole-pack cost before returning the menu.

If the provider fails, customers see a short service message rather than setup instructions. Vercel runtime logs contain private diagnostic codes, including `SERVICE_NOT_CONFIGURED`, `SERVICE_CREDENTIAL_REJECTED`, `SERVICE_MODEL_UNAVAILABLE` and `PROVIDER_FAILURE`.

See [Vercel's environment-variable guide](https://vercel.com/docs/environment-variables/managing-environment-variables), [the README](../README.md) and [AI setup](AI.md).
