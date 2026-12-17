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

async function endpoint({ generate, platformBody, headers = {} }) {
  let calls = 0
  const request = Readable.from(platformBody === undefined ? [JSON.stringify(preferences({ budget: 3500 }))] : [])
  if (platformBody !== undefined) Object.defineProperty(request, "body", { get() {
    if (typeof platformBody === "function") return platformBody()
    return platformBody
  } })
  request.method = "POST"
  request.headers = { host: "localhost:3000", origin: "http://localhost:3000", "x-forwarded-for": randomUUID(), ...headers }
  const response = { writeHead(status) { this.status = status }, end(text) { this.data = JSON.parse(text) } }
  await handleAI(request, response, {
    generate: async (...args) => { calls++; return generate(...args) },
    ingredients: products.map(product => ({ ...product,
      price_cents: product.id === "pasta" ? 1500 : product.id === "tomato" ? 1800 : product.price_cents,
    })),
  })
  return { response, calls }
}
test("AI endpoint validates a full menu without a database or account and rejects foreign origins", async () => {
  const { response, calls } = await endpoint({ generate: async () => ({ dinners: [dinner(0), dinner(1)] }) })
  assert.equal(response.status, 200)
  assert.equal(response.data.total, 3300)
  assert.deepEqual(response.data.dinners.map(dish => dish.day), [0, 1])
  assert.equal(calls, 1)
  const invalid = await endpoint({ generate: async () => ({ dinners: [] }) })
  assert.equal(invalid.response.status, 422)
  assert.equal(invalid.response.data.dinners, undefined)
  const foreign = await endpoint({ headers: { origin: "https://another-site.example" }, generate: () => { throw Error("Must not call AI") } })
  assert.equal(foreign.response.status, 403)
  assert.equal(foreign.calls, 0)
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
    assert.equal(calls, 0)
  }
  const oversized = await endpoint({ generate, platformBody: { ...input, notes: "x".repeat(21000) } })
  assert.equal(oversized.response.status, 413)
  assert.equal(oversized.calls, 0)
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
test("Gemini uses only the private server key, ignores visitor keys and retries temporary failures", async () => {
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
    const pageKey = "test-gemini-key-for-this-page-only"
    const request = Readable.from([JSON.stringify(preferences({ budget: 3500 }))])
    request.method = "POST"
    request.headers = { host: "localhost:3000", "x-forwarded-for": randomUUID(), "x-gemini-api-key": pageKey }
    const response = { writeHead(status) { this.status = status }, end(text) { this.data = JSON.parse(text) } }
    await handleAI(request, response, {
      ingredients: products.map(product => ({ ...product, price_cents: product.id === "pasta" ? 1500 : product.id === "tomato" ? 1800 : product.price_cents })),
      fetcher: async (url, options) => {
        assert.ok(url.startsWith("https://generativelanguage.googleapis.com/"))
        assert.equal(options.headers["x-goog-api-key"], "test-server-only-key")
        assert.ok(!options.body.includes(pageKey))
        return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ dinners: [dinner(0), dinner(1)] }) }] } }] })
      },
    })
    assert.equal(response.status, 200)
    assert.equal(response.data.total, 3300)
    assert.ok(!JSON.stringify(response.data).includes(pageKey))
    await assert.rejects(gemini(plan, async () => new Response(null, { status: 429 })), error => error.code === "SERVICE_LIMIT")
    await assert.rejects(gemini(plan, async () => new Response(null, { status: 404 })), error => error.code === "SERVICE_MODEL_UNAVAILABLE")
    let attempts = 0
    const recovered = await gemini(plan, async () => {
      if (++attempts === 1) return new Response(null, { status: 503 })
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ dinners: [dinner(0), dinner(1)] }) }] } }] })
    })
    assert.equal(attempts, 2)
    assert.equal(recovered.dinners.length, 2)
    process.env.GEMINI_API_KEY = ""
    let contacted = false
    const missing = Readable.from([JSON.stringify(preferences({ budget: 3500 }))])
    missing.method = "POST"
    missing.headers = { host: "localhost:3000", "x-forwarded-for": randomUUID(), "x-gemini-api-key": pageKey }
    const unavailable = { writeHead(status) { this.status = status }, end(text) { this.data = JSON.parse(text) } }
    await handleAI(missing, unavailable, { ingredients: products, fetcher: () => { contacted = true; throw Error("No provider call without the owner key") } })
    assert.equal(unavailable.status, 503)
    assert.equal(contacted, false)
    assert.doesNotMatch(unavailable.data.error, /key|Gemini|connection settings/i)
  } finally {
    if (previous === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = previous
    if (previousModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = previousModel
  }
})
