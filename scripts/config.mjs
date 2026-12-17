import { cpSync, mkdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

export const root = fileURLToPath(new URL("../", import.meta.url))
export const options = {
  absWorkingDir: root,
  entryPoints: ["src/app.js"],
  outdir: "dist",
  bundle: true,
  format: "esm",
  splitting: true,
  target: "es2022",
  chunkNames: "modules/[name]-[hash]",
  logLevel: "info",
}

export function copyPublic() {
  mkdirSync(new URL("../dist/", import.meta.url), { recursive: true })
  cpSync(new URL("../public/", import.meta.url), new URL("../dist/", import.meta.url), {
    recursive: true,
  })
}
