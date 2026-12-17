import { createServer, request } from "node:http"
import { existsSync, readFileSync } from "node:fs"
import { parseEnv } from "node:util"
import { createHmac } from "node:crypto"
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"
import { aiStatus, handleAI } from "./ai.mjs"

const root = fileURLToPath(new URL("../", import.meta.url))
const hosted = existsSync(resolve(root, ".env.hosted"))
const envFile = resolve(root, hosted ? ".env.hosted" : ".env")
if (!existsSync(envFile))
  throw Error("Database configuration is missing. Run npm run local, or configure .env.hosted using .env.hosted.example.")
const settings = parseEnv(readFileSync(envFile, "utf8"))
function config() {
  if (hosted) {
    const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = settings
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !/^sb_publishable_[\w-]+$/.test(key))
      throw Error("Set a hosted project URL and publishable key in .env.hosted.")
    return { url, key }
  }
  if (!settings.JWT_SECRET) throw Error("JWT_SECRET is missing. Check the local .env file.")
  // Only a limited anon JWT is public. Auth issues per-user authenticated JWTs.
  const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url")
  const header = encode({ alg: "HS256", typ: "JWT" }) + "." + encode({ role: "anon", iss: "plateful" })
  return {
    url: null,
    key: header + "." + createHmac("sha256", settings.JWT_SECRET).update(header).digest("base64url"),
  }
}
const cfg = config()
const types = {
  html: "text/html; charset=utf-8",
  css: "text/css",
  js: "text/javascript",
  jpg: "image/jpeg",
  svg: "image/svg+xml",
  map: "application/json",
}
const server = createServer((req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Referrer-Policy", "same-origin")
  res.setHeader("Cache-Control", "no-store")
  const path = req.url.split("?")[0]
  const fail = (code) => {
    if (!res.headersSent) res.writeHead(code)
    res.end()
  }
  if (path === "/api/ai/status" && req.method === "GET") {
    res.setHeader("Content-Type", "application/json")
    return res.end(JSON.stringify(aiStatus()))
  }
  if (path === "/api/ai/generate") return void handleAI(req, res, cfg)
  // Local gateway. Neither a database login nor a privileged Auth API is exposed.
  if (!hosted && /^\/(auth|rest)\/v1\//.test(path)) {
    const auth = path.startsWith("/auth/")
    if (auth && !/^\/auth\/v1\/(signup|token|user|logout)$/.test(path)) return fail(404)
    if (!["GET", "POST", "HEAD"].includes(req.method)) return fail(405)
    const headers = {}
    for (const name of [
      "authorization",
      "content-type",
      "content-length",
      "accept",
      "prefer",
      "x-supabase-api-version",
      "range",
      "range-unit",
    ])
      if (req.headers[name]) headers[name] = req.headers[name]
    const proxy = request(
      {
        host: "127.0.0.1",
        port: auth ? 55321 : 55322,
        method: req.method,
        path: req.url.slice(8),
        headers,
        timeout: 12000,
      },
      (r) => {
        const h = {}
        for (const name of ["content-type", "content-range", "www-authenticate"])
          if (r.headers[name]) h[name] = r.headers[name]
        res.writeHead(r.statusCode, h)
        r.pipe(res)
      },
    )
    proxy.on("timeout", () => proxy.destroy()).on("error", () => fail(503))
    return req.pipe(proxy)
  }
  if (path === "/config.json") {
    res.setHeader("Content-Type", "application/json")
    return res.end(JSON.stringify(cfg))
  }
  const file = path === "/" ? "/index.html" : path
  const asset = resolve(root, "dist", "." + file)
  if (!/^\/(?:(?:assets|styles|modules)\/)?[a-zA-Z0-9_-]+\.(js(?:\.map)?|html|css|jpg|svg)$/.test(file) || !existsSync(asset))
    return fail(404)
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; connect-src 'self' " +
      (cfg.url || "") +
      "; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'",
  )
  res.setHeader("Content-Type", types[file.split(".").pop()])
  res.end(readFileSync(asset))
})
server.listen(Number(process.env.PORT || 3000), process.env.HOST || "127.0.0.1", () =>
  console.log(
    "Plateful on port " +
      server.address().port +
      " · " +
      (hosted ? "Supabase hosted" : "Supabase local"),
  ),
)
