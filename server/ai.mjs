import { existsSync, readFileSync } from "node:fs"
import { parseEnv } from "node:util"
import { prepareAI, aiSchema, aiPrompt, validateAI, ensureTargetPossible, analyzeAIResult } from "../src/domain/ai.js"
import { fitIngredientsToTarget } from "../src/domain/budget-fit.js"

const defaultModel = "gemini-3.5-flash-lite"

function settings() {
  const file = new URL("../.env.ai", import.meta.url)
  return { ...(existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {}), ...process.env }
}
export function aiStatus() {
  const config = settings()
  return { configured: !!config.GEMINI_API_KEY?.trim(), provider: "Gemini", model: config.GEMINI_MODEL || defaultModel }
}
export async function gemini(plan, fetcher = fetch, { feedback = null, signal } = {}) {
  const config = settings()
  if (!config.GEMINI_API_KEY?.trim())
    throw Object.assign(Error("AI is not connected yet. Add a free Gemini API key to the server's .env.ai file."), { status: 503 })
  const model = config.GEMINI_MODEL || defaultModel
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw Error("Invalid Gemini model configuration.")
  const result = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": config.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: "You create practical dinner recipes. Obey ingredient restrictions, dietary requirements and the whole-pack budget. Return only the requested JSON object." }] },
      contents: [{ role: "user", parts: [{ text: aiPrompt(plan, feedback) }] }],
      generationConfig: { maxOutputTokens: 7000, responseMimeType: "application/json", responseJsonSchema: aiSchema(plan, { instructionsOnly: !!feedback?.fixed_dinners }) },
    }),
    signal: AbortSignal.any([AbortSignal.timeout(45000), ...(signal ? [signal] : [])]),
  })
  if (result.status === 429) throw Object.assign(Error("The free AI limit has been reached. Try later or use the catalogue planner."), { status: 429 })
  if ([401, 403].includes(result.status)) throw Object.assign(Error("The Gemini API key is invalid or this model is not enabled for the project."), { status: 503 })
  if (result.status === 404) throw Object.assign(Error("The selected Gemini model is unavailable for this API key. Update GEMINI_MODEL in the server's .env.ai file."), { status: 503 })
  if (!result.ok) throw Object.assign(Error("Gemini could not generate a menu. Check the model settings and try again."), { status: 502 })
  const data = await result.json()
  const candidate = data.candidates?.[0]
  if (candidate?.finishReason !== "STOP") throw Error("AI did not complete the recipes. Try again.")
  try { return JSON.parse(candidate.content.parts.map(part => part.text || "").join("")) }
  catch { throw Error("AI returned an unreadable menu. Try again.") }
}

async function body(req) {
  let parsed
  try { parsed = req.body }
  catch { throw Object.assign(Error("Invalid request."), { status: 400 }) }
  if (parsed !== undefined) {
    const text = typeof parsed === "string" ? parsed : Buffer.isBuffer(parsed) ? parsed.toString("utf8") : JSON.stringify(parsed)
    if (Buffer.byteLength(text) > 20000) throw Object.assign(Error("The request is too large."), { status: 413 })
    try { return JSON.parse(text) }
    catch { throw Object.assign(Error("Invalid request."), { status: 400 }) }
  }
  let text = ""
  for await (const chunk of req) {
    text += chunk
    if (Buffer.byteLength(text) > 20000) throw Object.assign(Error("The request is too large."), { status: 413 })
  }
  try { return JSON.parse(text) } catch { throw Object.assign(Error("Invalid request."), { status: 400 }) }
}
const limits = new Map()
const generateMenu = (plan, feedback, signal) => gemini(plan, fetch, { feedback, signal })
export async function fitAIWeek(plan, generate, { beforeAttempt = () => {}, signal } = {}) {
  if (!plan.active.length) return validateAI({ dinners: [] }, plan, { matchBudget: true })
  ensureTargetPossible(plan)
  let feedback = null
  let fixed = null
  for (let attempt = 0; attempt < 3; attempt++) {
    signal?.throwIfAborted()
    beforeAttempt()
    const result = await generate(plan, feedback, signal)
    try {
      let candidate = result
      if (fixed) {
        if (!Array.isArray(result?.dinners) || result.dinners.length !== fixed.length ||
            new Set(result.dinners.map(dish => dish?.day)).size !== fixed.length ||
            fixed.some(dish => !result.dinners.some(written => written?.day === dish.day)))
          throw Error("AI did not write every assigned dinner. Return each selected day exactly once.")
        candidate = { dinners: fixed.map(dish => {
          const written = result.dinners.find(written => written.day === dish.day)
          return { ...dish, name: written.name, minutes: written.minutes, instructions: written.instructions }
        }) }
      }
      return validateAI(candidate, plan, { matchBudget: true })
    }
    catch (error) {
      if (attempt === 2) throw Object.assign(Error(error.message + " Couldn’t match your selections after replanning. Adjust the budget, ingredients or cooking nights and try again."), { status: 422 })
      if (!fixed) fixed = fitIngredientsToTarget(result, plan)?.dinners || null
      feedback = {
        problem: error.message,
        ...(fixed ? { fixed_dinners: fixed } : {
          ...analyzeAIResult(result, plan), previous_dinners: error.dinners || result?.dinners,
          action: "Revise the whole menu using different or higher-quality ingredients when underspending, and lower-cost recipes when overspending. Respect serving limits. Return the complete revised week, not a partial fix.",
        }),
      }
    }
  }
}
export async function handleAI(req, res, cfg, { generate = generateMenu, fetcher = fetch } = {}) {
  const reply = (status, data) => {
    if (res.destroyed || res.writableEnded) return
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" })
    res.end(JSON.stringify(data))
  }
  let owner, locked = false
  const controller = new AbortController()
  const disconnected = () => { if (!res.writableEnded) controller.abort() }
  res.once?.("close", disconnected)
  try {
    if (req.method !== "POST") return reply(405, { error: "Use POST." })
    if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)
      return reply(403, { error: "This request must come from Plateful." })
    if (!req.headers.authorization?.startsWith("Bearer ")) return reply(401, { error: "Sign in to your planner first." })
    const headers = { Authorization: req.headers.authorization, apikey: cfg.key }
    const auth = cfg.url ? cfg.url + "/auth/v1" : "http://127.0.0.1:55321"
    const rest = cfg.url ? cfg.url + "/rest/v1" : "http://127.0.0.1:55322"
    const user = await fetcher(auth + "/user", { headers, signal: AbortSignal.timeout(10000) })
    if (!user.ok) return reply(401, { error: "Your session expired. Reload the planner." })
    owner = (await user.json()).id
    const now = Date.now()
    for (const [id, entry] of limits) if (!entry.busy && entry.until < now) limits.delete(id)
    const limit = limits.get(owner) || { count: 0, busy: false, until: now + 600000 }
    if (limit.busy || limit.count >= 5) return reply(429, { error: "Please wait before generating another AI menu." })
    limit.busy = true
    limits.set(owner, limit)
    locked = true
    const input = await body(req)
    const catalogue = await fetcher(rest + "/ingredients?select=*&order=name", { headers, signal: AbortSignal.timeout(10000) })
    if (!catalogue.ok) throw Object.assign(Error("Couldn’t load ingredient prices. Try again."), { status: 503 })
    const plan = prepareAI(input, await catalogue.json())
    const checked = await fitAIWeek(plan, generate, {
      signal: controller.signal,
      beforeAttempt() {
        if (limit.count >= 5) throw Object.assign(Error("The AI generation limit has been reached. Please try again later."), { status: 429 })
        limit.count++
      },
    })
    controller.signal.throwIfAborted()
    let assignments = []
    if (checked.dinners.length) {
      const saved = await fetcher(rest + "/rpc/create_ai_recipes", {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ dishes: checked.dinners }), signal: AbortSignal.timeout(10000),
      })
      if (!saved.ok) throw Object.assign(Error("Couldn’t save the AI recipes. Check the database migrations or try again."), { status: 503 })
      assignments = await saved.json()
    }
    const week = Array(7).fill(null)
    for (const assignment of assignments) week[assignment.day] = assignment.id
    reply(200, { week, total: checked.total })
  } catch (error) {
    reply(error.status || 422, { error: ["TimeoutError", "AbortError"].includes(error.name) ? "AI took too long. Try again." : error.message || "AI generation failed." })
  } finally {
    res.removeListener?.("close", disconnected)
    if (locked) limits.get(owner).busy = false
  }
}
