import { test } from "node:test"
import assert from "node:assert/strict"
import { hostedConfig } from "../../server/config.mjs"
import { handleHosted } from "../../server/hosted.mjs"
import { loadConfig } from "../../src/services/config.js"

const env = { SUPABASE_URL: "https://plateful-test.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
  GEMINI_API_KEY: "private-gemini-key", DB_PASSWORD: "private-database-password" }
const token = role => "eyJhbGciOiJIUzI1NiJ9." + Buffer.from(JSON.stringify({ role })).toString("base64url") + ".test_signature"
async function endpoint({ url = "/config.json", method = "GET", query, settings = env, ai } = {}) {
  const req = { url, method, query }
  const res = { writeHead(code, headers) { this.code = code; this.headers = headers }, end(body) { this.body = body } }
  await handleHosted(req, res, { env: settings, ai, status: () => ({ configured: true, provider: "Gemini" }) })
  return res
}

test("hosted config exposes only public Supabase settings and rejects privileged credentials", () => {
  assert.deepEqual(hostedConfig(env), { url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY })
  assert.equal(hostedConfig({ ...env, SUPABASE_URL: env.SUPABASE_URL + "/" }).url, env.SUPABASE_URL)
  assert.deepEqual(hostedConfig({ SUPABASE_URL: env.SUPABASE_URL, SUPABASE_ANON_KEY: token("anon") }), { url: env.SUPABASE_URL, key: token("anon") })
  for (const settings of [{}, { SUPABASE_URL: env.SUPABASE_URL }, { ...env, SUPABASE_URL: "http://localhost:55322" },
    { ...env, SUPABASE_PUBLISHABLE_KEY: "sb_secret_private" }, { ...env, SUPABASE_PUBLISHABLE_KEY: token("service_role") }]) {
    assert.throws(() => hostedConfig(settings))
  }
})

test("Vercel routes serve config/status, require POST for AI and never fall back to a local database", async () => {
  for (const options of [{}, { url: "/api/index?route=config" }, { url: "/api/index", query: { route: "config" } }]) {
    const res = await endpoint(options)
    assert.equal(res.code, 200)
    assert.deepEqual(JSON.parse(res.body), { url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY })
    assert.ok(!res.body.includes(env.GEMINI_API_KEY) && !res.body.includes(env.DB_PASSWORD))
    assert.equal(res.headers["Cache-Control"], "no-store")
  }
  const missing = await endpoint({ settings: {} })
  assert.equal(missing.code, 503)
  assert.match(JSON.parse(missing.body).error, /SUPABASE_URL.*SUPABASE_PUBLISHABLE_KEY/)
  assert.equal((await endpoint({ method: "POST" })).code, 405)
  assert.equal((await endpoint({ method: "HEAD" })).body, undefined)
  const status = await endpoint({ url: "/api/index?route=ai/status" })
  assert.deepEqual(JSON.parse(status.body), { configured: true, provider: "Gemini" })
  let called = false
  const generate = await endpoint({ url: "/api/ai/generate", method: "POST", ai: async (req, res, cfg) => {
    called = true
    assert.equal(req.method, "POST")
    assert.deepEqual(cfg, { url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY })
    res.writeHead(200, {})
    res.end("generated")
  } })
  assert.equal(called, true)
  assert.equal(generate.body, "generated")
  called = false
  assert.equal((await endpoint({ url: "/api/index?route=ai/generate", method: "POST", settings: {}, ai: () => { called = true } })).code, 503)
  assert.equal(called, false)
  assert.equal((await endpoint({ url: "/api/ai/generate" })).code, 405)
  assert.equal((await endpoint({ url: "/unknown" })).code, 404)
})

test("the browser reports missing, HTML and invalid configuration responses clearly", async () => {
  const local = { url: null, key: "public-local-key" }
  assert.deepEqual(await loadConfig(async (url, options) => {
    assert.equal(url, "/config.json")
    assert.equal(options.cache, "no-store")
    return Response.json(local)
  }), local)
  await assert.rejects(loadConfig(async () => new Response("NOT_FOUND", { status: 404 })), /configuration API is missing/)
  await assert.rejects(loadConfig(async () => new Response("<html>Not JSON</html>", { headers: { "content-type": "text/html" } })), /configuration API is missing/)
  await assert.rejects(loadConfig(async () => Response.json({ error: "Add the Supabase environment variables." }, { status: 503 })), /Add the Supabase environment/)
  for (const cfg of [null, {}, { url: env.SUPABASE_URL }, { url: "http://localhost", key: "key" }])
    await assert.rejects(loadConfig(async () => Response.json(cfg)), /invalid database configuration/)
})
