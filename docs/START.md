# Run in VS Code

Open [Plateful.code-workspace](../Plateful.code-workspace), or open the project folder directly.

With Node.js 22.12 or later installed, press **Ctrl+Shift+B** (or **Command+Shift+B** on macOS) to install dependencies and start the app. Alternatively run these commands in the integrated terminal:

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. Source changes rebuild automatically; refresh your browser to see them. Press Ctrl+C in the terminal to stop.

Edit `src/app.js` for app behavior, `src/ui/views.js` for screens, `public/styles/` for styling, and `src/data/catalogue.json` for catalogue prices and recipes. See [the README](../README.md) for the full structure.
