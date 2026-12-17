import { test } from "node:test"
import assert from "node:assert/strict"
import { handleHosted } from "../../server/hosted.mjs"

async function endpoint({ url = "/api/ai/status", method = "GET", query, ai } = {}) {
  const req = { url, method, query }
  const res = { writeHead(code, headers) { this.code = code; this.headers = headers }, end(body) { this.body = body } }
  await handleHosted(req, res, { ai, status: () => ({ configured: false, provider: "Gemini" }) })
  return res
}
test("Vercel AI routes work without database settings or a server API key", async () => {
  for (const options of [{}, { url: "/api/index?route=ai/status" }, { url: "/api/index", query: { route: "ai/status" } }]) {
    const res = await endpoint(options)
    assert.equal(res.code, 200)
    assert.deepEqual(JSON.parse(res.body), { configured: false, provider: "Gemini" })
    assert.equal(res.headers["Cache-Control"], "no-store")
  }
  assert.equal((await endpoint({ method: "POST" })).code, 405)
  assert.equal((await endpoint({ method: "HEAD" })).body, undefined)
  let called = false
  const res = await endpoint({ url: "/api/index?route=ai/generate", method: "POST", ai: async (req, res) => {
    called = true
    assert.equal(req.method, "POST")
    res.writeHead(200, {})
    res.end("generated")
  } })
  assert.equal(called, true)
  assert.equal(res.body, "generated")
  assert.equal((await endpoint({ url: "/api/ai/generate" })).code, 405)
  assert.equal((await endpoint({ url: "/config.json" })).code, 404)
})
