import { createServer } from "node:http"
import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { resolve } from "node:path"
import { handleHosted } from "./hosted.mjs"

const root = fileURLToPath(new URL("../", import.meta.url))
const types = { html: "text/html; charset=utf-8", css: "text/css", js: "application/javascript", jpg: "image/jpeg", svg: "image/svg+xml", map: "application/json" }
const server = createServer((req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Referrer-Policy", "same-origin")
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Content-Security-Policy", "default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'")
  const path = req.url.split("?")[0]
  if (path.startsWith("/api/")) return void handleHosted(req, res)
  const file = path === "/" ? "/index.html" : path
  const asset = resolve(root, "dist", "." + file)
  if (!/^(GET|HEAD)$/.test(req.method) || !/^\/(?:(?:assets|styles|modules)\/)?[a-zA-Z0-9_-]+\.(js(?:\.map)?|html|css|jpg|svg)$/.test(file) || !existsSync(asset)) {
    res.writeHead(404)
    return res.end()
  }
  res.setHeader("Content-Type", types[file.split(".").pop()])
  res.end(req.method === "HEAD" ? undefined : readFileSync(asset))
})
server.listen(Number(process.env.PORT || 3000), process.env.HOST || "127.0.0.1", () =>
  console.log("Plateful on port " + server.address().port + " · saves in your browser"),
)
