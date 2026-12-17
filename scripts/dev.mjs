import { context } from "esbuild"
import { spawn } from "node:child_process"
import { existsSync, rmSync, watch } from "node:fs"
import { resolve, relative, isAbsolute } from "node:path"
import { options, copyPublic, root } from "./config.mjs"

const hosted = existsSync(resolve(root, ".env.hosted"))
if (process.argv.includes("--hosted") && !hosted)
  throw Error("Hosted settings are missing. Configure .env.hosted using .env.hosted.example (see docs/SETUP.md).")
if (!hosted && !existsSync(resolve(root, ".env")))
  throw Error("Database configuration is missing. Run npm run dev for local setup, or configure .env.hosted first.")
copyPublic()
const builder = await context({ ...options, sourcemap: true })
await builder.rebuild()
await builder.watch()

const publicRoot = resolve(root, "public")
const distRoot = resolve(root, "dist")
const assets = watch(publicRoot, { recursive: true }, (_event, file) => {
  if (!file) return
  const source = resolve(publicRoot, file)
  const path = relative(publicRoot, source)
  if (path.startsWith("..") || isAbsolute(path)) return
  if (existsSync(source)) copyPublic()
  else rmSync(resolve(distRoot, path), { recursive: true, force: true })
})

const server = spawn(process.execPath, ["--watch", "server/index.mjs"], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
})
let closing = false
async function close(code = 0) {
  if (closing) return
  closing = true
  assets.close()
  server.kill("SIGTERM")
  await builder.dispose()
  process.exitCode = code
}
server.on("error", (error) => {
  console.error(error.message)
  close(1)
})
server.on("exit", (code) => close(code ?? 0))
process.on("SIGINT", () => close())
process.on("SIGTERM", () => close())
console.log("Watching src/, public/ and server/. Refresh the browser after editing.")
