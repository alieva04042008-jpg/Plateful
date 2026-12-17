# Full-week AI planning

The main generation action asks Gemini to invent every cooking-night recipe together, using the chosen dates, budget, diet, allergies, pantry, schedule, extra groceries and saved food wishes. Quick dinners take at most 20 minutes. Eating-out and unplanned nights receive no recipe.

## Connect Gemini

Get an API key from [Google AI Studio](https://aistudio.google.com/api-keys). Open **Connection settings** when the planner asks for an access key, paste your Gemini API key into the password field and select **Create plan**. Saved keys keep these settings collapsed on later visits. **Remember on this device** is checked by default. It saves the key in this browser for later visits, separately from the meal plan. **Forget key** removes the saved key without deleting your dinners or shopping progress. Untick Remember for a key used only while the page is open. The key is sent only to this site's AI endpoint, then to Gemini; it is excluded from meal plans, exports and API responses.

Optionally configure a server key to skip the form: set `GEMINI_API_KEY` in Vercel and redeploy. Locally, copy [.env.ai.example](../.env.ai.example) to `.env.ai` and fill it in. The default model is `gemini-3.5-flash-lite`; `GEMINI_MODEL` can override it. No provider key is bundled or committed.

Provider free-tier quotas still apply. The app reports quota/configuration errors and does not switch to a paid provider or silently replace AI output with catalogue meals. Use **Browse recipes instead** to choose catalogue planning explicitly.

## Price validation

The trusted ingredient and price list is [src/data/catalogue.json](../src/data/catalogue.json). The model cannot change prices or add unpriced ingredients. The server validates dietary restrictions, quantities, day coverage, cooking times, serving limits and the combined whole-pack total. Ingredients at home cost zero; extra groceries join the same quantity pool.

For every €35–100 selection, the target is **budget minus €3 through budget**: €83 means €80–83. If the first response misses it, the app finds a compatible allocation of ingredients within portion limits and asks Gemini to write fresh recipes for those exact quantities. At most three model calls are made for one generation. Impossible combinations produce an error.

A week without cooking nights needs no model request. The browser independently checks returned recipes and prices before importing them, then saves the plan locally. Reload restores the recipes, preferences and shopping progress without contacting a database.

The server's soft limit is five model calls per client address in ten minutes, with one active generation at a time. On Vercel this counter is per function instance; the provider's own quota applies separately.
