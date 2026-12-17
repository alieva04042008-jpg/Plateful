import { hostedConfig } from "./config.mjs"
import { aiStatus, handleAI } from "./ai.mjs"

export async function handleHosted(req, res, { env = process.env, ai = handleAI, status = aiStatus } = {}) {
  const reply = (code, data) => {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" })
    res.end(req.method === "HEAD" ? undefined : JSON.stringify(data))
  }
  const url = new URL(req.url, "http://localhost")
  const route = req.query?.route || url.searchParams.get("route") ||
    ({ "/config.json": "config", "/api/ai/status": "ai/status", "/api/ai/generate": "ai/generate" })[url.pathname]
  try {
    if (["config", "ai/status"].includes(route)) {
      if (!["GET", "HEAD"].includes(req.method)) return reply(405, { error: "Use GET." })
      return reply(200, route === "config" ? hostedConfig(env) : status())
    }
    if (route === "ai/generate") {
      if (req.method !== "POST") return reply(405, { error: "Use POST." })
      return await ai(req, res, hostedConfig(env))
    }
    return reply(404, { error: "Not found." })
  } catch (error) {
    return reply(503, { error: error.message || "The deployment is not configured. Check its environment variables." })
  }
}
