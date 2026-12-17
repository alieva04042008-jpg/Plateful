import { aiStatus, handleAI } from "./ai.mjs"

export async function handleHosted(req, res, { ai = handleAI, status = aiStatus } = {}) {
  const reply = (code, data) => {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
    res.end(req.method === "HEAD" ? undefined : JSON.stringify(data))
  }
  const url = new URL(req.url, "http://localhost")
  const route = req.query?.route || url.searchParams.get("route") ||
    ({ "/api/ai/status": "ai/status", "/api/ai/generate": "ai/generate" })[url.pathname]
  if (route === "ai/status") {
    if (!["GET", "HEAD"].includes(req.method)) return reply(405, { error: "Use GET." })
    return reply(200, status())
  }
  if (route === "ai/generate") {
    if (req.method !== "POST") return reply(405, { error: "Use POST." })
    return ai(req, res)
  }
  return reply(404, { error: "Not found." })
}
