import { accessToken } from "./db.js"

export async function status() {
  const result = await fetch("/api/ai/status", { signal: AbortSignal.timeout(10000) })
  if (!result.ok) throw Error("Couldn’t check the AI connection.")
  return result.json()
}
export async function generate(plan, signal) {
  const result = await fetch("/api/ai/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + await accessToken() },
    body: JSON.stringify(plan),
    signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
  })
  const data = await result.json()
  if (!result.ok) throw Error(data.error || "Couldn’t generate AI recipes. Try again.")
  return data
}
