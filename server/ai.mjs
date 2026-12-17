import { existsSync, readFileSync } from "node:fs"
import { parseEnv } from "node:util"
import catalogue from "../src/data/catalogue.json" with { type: "json" }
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
export async function gemini(plan, fetcher = fetch, { feedback = null, signal, apiKey } = {}) {
  const config = settings()
  const key = apiKey?.trim() || config.GEMINI_API_KEY?.trim()
  if (!key)
    throw Object.assign(Error("Paste your Gemini API key in the planner to generate your week."), { status: 503 })
  const model = config.GEMINI_MODEL || defaultModel
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw Error("Invalid Gemini model configuration.")
  const result = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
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
export async function handleAI(req, res, { generate, ingredients = catalogue.ingredients, fetcher = fetch } = {}) {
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
    const apiKey = req.headers["x-gemini-api-key"]?.trim()
    if (apiKey && !/^[a-zA-Z0-9_-]{20,200}$/.test(apiKey))
      return reply(400, { error: "Paste a valid Gemini API key." })
    owner = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "local").split(",")[0].trim()
    const now = Date.now()
    for (const [id, entry] of limits) if (!entry.busy && entry.until < now) limits.delete(id)
    const limit = limits.get(owner) || { count: 0, busy: false, until: now + 600000 }
    if (limit.busy || limit.count >= 5) return reply(429, { error: "Please wait before generating another AI menu." })
    limit.busy = true
    limits.set(owner, limit)
    locked = true
    const plan = prepareAI(await body(req), ingredients)
    const checked = await fitAIWeek(plan, generate || ((plan, feedback, signal) => gemini(plan, fetcher, { feedback, signal, apiKey })), {
      signal: controller.signal,
      beforeAttempt() {
        if (limit.count >= 5) throw Object.assign(Error("The AI generation limit has been reached. Please try again later."), { status: 429 })
        limit.count++
      },
    })
    controller.signal.throwIfAborted()
    reply(200, checked)
  } catch (error) {
    reply(error.status || 422, { error: ["TimeoutError", "AbortError"].includes(error.name) ? "AI took too long. Try again." : error.message || "AI generation failed." })
  } finally {
    res.removeListener?.("close", disconnected)
    if (locked) limits.get(owner).busy = false
  }
}
