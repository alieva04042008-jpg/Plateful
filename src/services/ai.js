import catalogue from "../data/catalogue.json" with { type: "json" }
import { prepareAI, validateAI } from "../domain/ai.js"
// Remove credentials saved by earlier versions; visitors never provide service keys.
try { globalThis.localStorage?.removeItem("plateful.gemini-key.v1") } catch {}

export async function generate(plan, signal) {
  if (!plan.schedule.some(day => ["cook", "quick"].includes(day)))
    return validateAI({ dinners: [] }, prepareAI(plan, catalogue.ingredients), { matchBudget: true })
  const result = await fetch("/api/ai/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(plan),
    signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
  })
  const data = await result.json()
  if (!result.ok) throw Error(data.error || "Couldn’t create your plan. Please try again.")
  return data
}
