import { test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Readable } from "node:stream"
import catalogue from "../fixtures/catalogue.json" with { type: "json" }
import { fresh, spendingRange } from "../../src/domain/planner.js"
import { prepareAI, validateAI, aiPrompt } from "../../src/domain/ai.js"
import { handleAI, gemini, aiStatus, fitAIWeek } from "../../server/ai.mjs"

const products = catalogue.ingredients.map(item => ({
  ...item, diet: ["salmon", "tuna"].includes(item.id) ? 0 : ["eggs", "cheese"].includes(item.id) ? 1 : 2,
}))
const preferences = changes => ({ ...fresh(), budget: 10000, schedule: ["cook", "quick", ...Array(5).fill("open")], ...changes })
const dinner = (day, ingredients = [{ id: "pasta", quantity: 100 }, { id: "tomato", quantity: 200 }]) => ({
  day, name: "Tomato pasta variation " + day, minutes: 20,
  instructions: ["Cook the pasta in water.", "Warm the tomatoes and combine with the pasta."], ingredients,
})

test("the AI receives the entire selected week, dates, preferences, pantry and shared budget", () => {
  const choices = preferences({
    start: "2027-01-04", diet: 2, avoid: ["Peanuts"], home: ["oil", "salt", "carrots"],
    notes: "More vegetables and no repeating dinners.",
    schedule: ["cook", "quick", "out", "cook", "open", "quick", "cook"],
  })
  const plan = prepareAI(choices, products)
  const prompt = JSON.parse(aiPrompt(plan))
  assert.equal(prompt.week_start, choices.start)
  assert.equal(prompt.budget_cents, 10000)
  assert.equal(prompt.diet, "Vegan")
  assert.deepEqual(prompt.allergies, ["Peanuts"])
  assert.equal(prompt.food_wishes, choices.notes)
  assert.equal(prompt.schedule.length, 7)
  assert.deepEqual(prompt.schedule.map(day => day.status), choices.schedule)
  assert.equal(prompt.schedule[6].date, "2027-01-10")
  assert.deepEqual(prompt.days.map(day => day.day), [0, 1, 3, 5, 6])
  assert.ok(prompt.days.filter(day => day.type === "quick").every(day => day.max_minutes === 20))
  assert.equal(prompt.ingredients.find(item => item.id === "carrots").at_home, true)
  assert.equal(prompt.ingredients.find(item => item.id === "rice").price_cents, products.find(item => item.id === "rice").price_cents)
  assert.ok(!prompt.ingredients.some(item => ["peanut", "eggs", "cheese", "salmon", "tuna"].includes(item.id)))
  const complete = { dinners: [0, 1, 3, 5, 6].map(day => dinner(day)) }
  assert.equal(validateAI(complete, plan).dinners.length, 5)
  assert.throws(() => validateAI({ dinners: [dinner(0)] }, plan), /incomplete week/)
  assert.throws(() => prepareAI({ ...choices, start: "2027-01-05" }, products), /Monday/)
})

test("AI menus use whole packs, shared ingredients, pantry and extra groceries", () => {
  const result = { dinners: [dinner(1), dinner(0)] }
  assert.equal(validateAI(result, prepareAI(preferences(), products)).total, 194)
  assert.equal(validateAI(result, prepareAI(preferences({ home: ["tomato"] }), products)).total, 95)
  assert.equal(validateAI(result, prepareAI(preferences({ extras: [{ k: "pasta", q: 400 }] }), products)).total, 289)
  assert.deepEqual(validateAI(result, prepareAI(preferences(), products)).dinners.map(item => item.day), [0, 1])
})
test("AI cannot override the budget, ingredients, allergies, diet or quick-day limit", () => {
  const costly = { dinners: [0, 1].map(day => dinner(day, [
    { id: "salmon", quantity: 300 }, { id: "cheese", quantity: 150 }, { id: "nuts", quantity: 60 },
    { id: "tuna", quantity: 120 }, { id: "tofu", quantity: 100 }, { id: "rice", quantity: 80 },
  ])) }
  assert.throws(() => validateAI(costly, prepareAI(preferences({ budget: 3500 }), products)), /above your/)
  const unknown = { dinners: [dinner(0), dinner(1, [{ id: "truffle", quantity: 10 }, { id: "rice", quantity: 80 }])] }
  assert.throws(() => validateAI(unknown, prepareAI(preferences(), products)), /unknown or excluded/)
  const eggs = { dinners: [dinner(0), dinner(1, [{ id: "eggs", quantity: 2 }, { id: "rice", quantity: 80 }])] }
  for (const changes of [{ diet: 2 }, { avoid: ["Eggs"] }])
    assert.throws(() => validateAI(eggs, prepareAI(preferences(changes), products)), /excluded ingredient/)
  assert.throws(() => validateAI({ dinners: [dinner(0), { ...dinner(1), minutes: 25 }] }, prepareAI(preferences(), products)), /takes too long/)
  assert.throws(() => validateAI({ dinners: [dinner(0), dinner(0)] }, prepareAI(preferences(), products)), /invalid dinner days/)
  assert.throws(() => validateAI({ dinners: [dinner(0)] }, prepareAI(preferences(), products)), /incomplete week/)
  assert.throws(() => prepareAI(preferences({ budget: 10001 }), products), /€100/)
  assert.throws(() => prepareAI(preferences({ budget: 3499 }), products), /€35/)
  assert.equal(prepareAI(preferences({ budget: 3500 }), products).budget, 3500)
  assert.equal(fresh().budget, 3500)
})
test("an empty dinner week needs no model or new recipes", () => {
  const plan = prepareAI(preferences({ schedule: Array(7).fill("out") }), products)
  assert.deepEqual(validateAI({ dinners: [] }, plan), { dinners: [], total: 0 })
})

async function endpoint({ generate, authorized = true, platformBody }) {
  const calls = []
  const request = Readable.from(platformBody === undefined ? [JSON.stringify(preferences({ budget: 3500 }))] : [])
  if (platformBody !== undefined) Object.defineProperty(request, "body", { get() {
    if (typeof platformBody === "function") return platformBody()
    return platformBody
  } })
  request.method = "POST"
  request.headers = { authorization: "Bearer user-session", host: "localhost:3000", origin: "http://localhost:3000" }
  const response = { writeHead(status) { this.status = status }, end(text) { this.data = JSON.parse(text) } }
  await handleAI(request, response, { url: null, key: "public-anon-key" }, {
    generate,
    fetcher: async (url, options) => {
      calls.push(url)
      assert.equal(options.headers.Authorization, "Bearer user-session")
      if (url.endsWith("/user")) return Response.json({ id: randomUUID() }, { status: authorized ? 200 : 401 })
      if (url.includes("/ingredients?")) return Response.json(products.map(product => ({ ...product,
        price_cents: product.id === "pasta" ? 1500 : product.id === "tomato" ? 1800 : product.price_cents,
      })))
      if (url.endsWith("/create_ai_recipes")) return Response.json([{ day: 0, id: 20 }, { day: 1, id: 21 }])
      throw Error("Unexpected request")
    },
  })
  return { response, calls }
}
test("AI endpoint verifies the session, validates model output, and only then saves recipes", async () => {
  const { response, calls } = await endpoint({ generate: async () => ({ dinners: [dinner(0), dinner(1)] }) })
  assert.equal(response.status, 200)
  assert.equal(response.data.total, 3300)
  assert.deepEqual(response.data.week, [20, 21, null, null, null, null, null])
  assert.equal(calls.length, 3)
  const invalid = await endpoint({ generate: async () => ({ dinners: [] }) })
  assert.equal(invalid.response.status, 422)
  assert.equal(invalid.calls.length, 2, "Invalid menus must never be persisted")
  const unauthorized = await endpoint({ authorized: false, generate: () => { throw Error("Must not call AI") } })
  assert.equal(unauthorized.response.status, 401)
  assert.equal(unauthorized.calls.length, 1)
})

test("Vercel's parsed JSON bodies work, while oversized and malformed bodies are rejected", async () => {
  const input = preferences({ budget: 3500 })
  const generate = async () => ({ dinners: [dinner(0), dinner(1)] })
  for (const platformBody of [input, JSON.stringify(input), Buffer.from(JSON.stringify(input))]) {
    const { response } = await endpoint({ generate, platformBody })
    assert.equal(response.status, 200)
    assert.equal(response.data.total, 3300)
  }
  for (const platformBody of ["{", () => { throw Error("Malformed JSON") }]) {
    const { response, calls } = await endpoint({ generate, platformBody })
    assert.equal(response.status, 400)
    assert.equal(calls.length, 1, "Invalid bodies must not reach the catalogue or recipe writes")
  }
  const oversized = await endpoint({ generate, platformBody: { ...input, notes: "x".repeat(21000) } })
  assert.equal(oversized.response.status, 413)
  assert.equal(oversized.calls.length, 1)
})

test("every selectable budget uses a strict budget-minus-€3 target, including the reported €83 case", () => {
  const result = { dinners: [dinner(0), dinner(1)] }
  const priced = price => products.map(product => ({ ...product, price_cents: product.id === "pasta" ? price : product.id === "tomato" ? 0 : product.price_cents }))
  for (let budget = 3500; budget <= 10000; budget += 100) {
    assert.deepEqual(spendingRange(preferences({ budget })), { min: budget - 300, max: budget })
    for (const total of [budget - 300, budget]) {
      const plan = prepareAI(preferences({ budget }), priced(total))
      assert.equal(validateAI(result, plan, { matchBudget: true }).total, total)
    }
    for (const total of [budget - 301, budget + 1]) {
      const plan = prepareAI(preferences({ budget }), priced(total))
      assert.throws(() => validateAI(result, plan, { matchBudget: true }), error => error.code === "BUDGET_TARGET")
    }
  }
  const reported = prepareAI(preferences({ budget: 8300 }), priced(3444))
  assert.throws(() => validateAI(result, reported, { matchBudget: true }), error => error.total === 3444 && error.target.min === 8000)
})

test("AI replans using exact basket feedback and never accepts an under-target menu", async () => {
  const priced = products.map(product => ({ ...product, price_cents: product.id === "pasta" ? 4000 : product.id === "tomato" ? 4100 : product.price_cents }))
  const plan = prepareAI(preferences({ budget: 8300 }), priced)
  const cheap = { dinners: [0, 1].map(day => dinner(day, [{ id: "rice", quantity: 80 }, { id: "lentils", quantity: 150 }])) }
  let attempts = 0
  const result = await fitAIWeek(plan, async (_plan, feedback) => {
    if (++attempts === 1) return cheap
    assert.equal(feedback.required_minimum_cents, 8000)
    assert.equal(feedback.verified_total_cents, 206)
    assert.equal(feedback.change_needed_cents, 7794)
    return { dinners: [dinner(0), dinner(1)] }
  })
  assert.equal(result.total, 8100)
  assert.equal(attempts, 2)
  attempts = 0
  await assert.rejects(fitAIWeek(plan, async () => { attempts++; return cheap }), /Couldn’t match/)
  assert.equal(attempts, 3)
  let called = false
  const pantry = prepareAI(preferences({ budget: 8300, home: products.map(product => product.id) }), products)
  await assert.rejects(fitAIWeek(pantry, async () => { called = true }), /cannot reach the spending target/)
  assert.equal(called, false)
})
test("Gemini uses the server key, structured output and honest quota errors", async () => {
  const previous = process.env.GEMINI_API_KEY
  const previousModel = process.env.GEMINI_MODEL
  process.env.GEMINI_API_KEY = "test-server-only-key"
  process.env.GEMINI_MODEL = "gemini-3.5-flash-lite"
  try {
    assert.ok(!JSON.stringify(aiStatus()).includes("test-server-only-key"))
    const plan = prepareAI(preferences(), products)
    const result = await gemini(plan, async (url, options) => {
      assert.ok(url.startsWith("https://generativelanguage.googleapis.com/"))
      assert.ok(url.includes("/gemini-3.5-flash-lite:generateContent"))
      assert.ok(!url.includes("test-server-only-key"))
      assert.equal(options.headers["x-goog-api-key"], "test-server-only-key")
      const request = JSON.parse(options.body)
      assert.equal(request.generationConfig.responseMimeType, "application/json")
      const grammar = request.generationConfig.responseJsonSchema
      assert.deepEqual(grammar.properties.dinners.items.required, ["day", "name", "minutes", "instructions", "ingredients"])
      assert.ok(!/"(?:minItems|maxItems|minimum|maximum|minLength|maxLength)"/.test(JSON.stringify(grammar)), "Keep nested provider grammar small; validate limits on the server")
      assert.ok(!options.body.includes("test-server-only-key"))
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ dinners: [dinner(0), dinner(1)] }) }] } }] })
    })
    assert.equal(result.dinners.length, 2)
    await assert.rejects(gemini(plan, async () => new Response(null, { status: 429 })), /free AI limit/)
    await assert.rejects(gemini(plan, async () => new Response(null, { status: 404 })), /selected Gemini model is unavailable/)
  } finally {
    if (previous === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = previous
    if (previousModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = previousModel
  }
})
