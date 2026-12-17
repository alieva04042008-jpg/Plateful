import { build } from "esbuild"
import { rmSync } from "node:fs"
import { options, copyPublic } from "./config.mjs"

rmSync(new URL("../dist/", import.meta.url), { recursive: true, force: true })
copyPublic()
await build({ ...options, minify: true })
