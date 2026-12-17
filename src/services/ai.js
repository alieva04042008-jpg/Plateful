import catalogue from "../data/catalogue.json" with { type: "json" }
import { prepareAI, validateAI } from "../domain/ai.js"
import { createKeyStore } from "./key-store.js"

const keys = createKeyStore()
export const getKey = () => keys.get()
export const setKey = (value, remember = true) => keys.set(value, remember)
export const shouldRememberKey = () => keys.shouldRemember()
export const forgetKey = () => keys.clear()

export async function status() {
  const result = await fetch("/api/ai/status", { signal: AbortSignal.timeout(10000) })
  if (!result.ok) throw Error("Couldn’t connect right now. Please try again.")
  return result.json()
}
export async function generate(plan, signal) {
  if (!plan.schedule.some(day => ["cook", "quick"].includes(day)))
    return validateAI({ dinners: [] }, prepareAI(plan, catalogue.ingredients), { matchBudget: true })
  const apiKey = getKey()
  const result = await fetch("/api/ai/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(apiKey ? { "X-Gemini-API-Key": apiKey } : {}) },
    body: JSON.stringify(plan),
    signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
  })
  const data = await result.json()
  if (!result.ok) throw Error(data.error || "Couldn’t create your plan. Please try again.")
  return data
}
