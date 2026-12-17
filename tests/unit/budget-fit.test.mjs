import { test } from "node:test"
import assert from "node:assert/strict"
import catalogue from "../fixtures/catalogue.json" with { type: "json" }
import proposed from "../fixtures/ai-week.json" with { type: "json" }
import { fresh } from "../../src/domain/planner.js"
import { aiPrompt, aiSchema, prepareAI, validateAI } from "../../src/domain/ai.js"
import { fitIngredientsToTarget } from "../../src/domain/budget-fit.js"
import { fitAIWeek } from "../../server/ai.mjs"

const products = catalogue.ingredients.map(product => ({
  ...product, diet: ["salmon", "tuna"].includes(product.id) ? 0 : ["eggs", "cheese"].includes(product.id) ? 1 : 2,
}))
const preferences = changes => prepareAI({ ...fresh(), ...changes }, products)

test("real catalogue prices fit low, intermediate, reported and maximum budgets without changing the model proposal", () => {
  const original = JSON.stringify(proposed)
  for (const budget of [3500, 5000, 6000, 8300, 10000]) {
    const plan = preferences({ budget })
    const fitted = fitIngredientsToTarget(proposed, plan)
    assert.ok(fitted, "No matching dinner allocation for €" + budget / 100)
    assert.ok(fitted.total >= budget - 300 && fitted.total <= budget)
    assert.deepEqual(fitted.dinners.map(dish => dish.day), [0, 1, 2, 3, 4, 5, 6])
    assert.deepEqual(validateAI(fitted, plan, { matchBudget: true }), fitted)
  }
  assert.equal(JSON.stringify(proposed), original)
})

test("budget fitting respects excluded ingredients, pantry, extras and inactive days", () => {
  const plan = preferences({ budget: 3500, diet: 2, avoid: ["Peanuts"],
    home: ["oil", "salt", "carrots"], extras: [{ k: "coconut", q: 400 }],
    schedule: ["cook", "quick", "out", "cook", "open", "quick", "cook"],
  })
  const allowed = new Set(plan.available.map(product => product.id))
  const safe = { dinners: proposed.dinners.filter(dish => plan.active.includes(dish.day)).map(dish => ({
    ...dish, minutes: 20, ingredients: dish.ingredients.filter(item => allowed.has(item.id)),
  })) }
  const fitted = fitIngredientsToTarget(safe, plan)
  assert.ok(fitted)
  assert.deepEqual(validateAI(fitted, plan, { matchBudget: true }), fitted)
  assert.deepEqual(fitted.dinners.map(dish => dish.day), plan.active)
  assert.ok(fitted.dinners.every(dish => dish.ingredients.every(item => allowed.has(item.id))))
  const excluded = structuredClone(safe)
  excluded.dinners[0].ingredients.push({ id: "salmon", quantity: 150 })
  assert.equal(fitIngredientsToTarget(excluded, plan), null, "Do not repair excluded ingredients silently")
  const unknown = structuredClone(safe)
  unknown.dinners[0].ingredients.push({ id: "unknown", quantity: 1 })
  assert.equal(fitIngredientsToTarget(unknown, plan), null)
  const missing = { dinners: safe.dinners.slice(1) }
  assert.equal(fitIngredientsToTarget(missing, plan), null)
  assert.equal(fitIngredientsToTarget(safe, preferences({ ...plan, budget: 10000 })), null, "Never pad an infeasible vegan basket")
})

test("Gemini must write fresh recipes for the exact fitted allocation before it can be returned", async () => {
  const plan = preferences({ budget: 8300 })
  let attempts = 0, allocation
  const fitted = await fitAIWeek(plan, async (_plan, feedback) => {
    if (++attempts === 1) return proposed
    allocation = feedback.fixed_dinners
    assert.equal(allocation.length, 7)
    const prompt = JSON.parse(aiPrompt(plan, feedback))
    assert.equal(prompt.dinners.length, 7)
    assert.equal(prompt.diet, "No restrictions")
    assert.deepEqual(prompt.dinners[0].ingredients.map(({ id, quantity }) => ({ id, quantity })), allocation[0].ingredients)
    const schema = aiSchema(plan, { instructionsOnly: true }).properties.dinners.items
    assert.deepEqual(schema.required, ["day", "name", "minutes", "instructions"])
    assert.equal(schema.properties.ingredients, undefined)
    return { dinners: [...allocation].reverse().map(dish => ({
      day: dish.day, name: "Freshly written dinner " + dish.day, minutes: 20,
      instructions: ["Prepare all the assigned ingredients.", "Cook and serve the assigned dinner."],
      ingredients: [{ id: "unknown", quantity: 99999 }],
    })) }
  })
  assert.equal(attempts, 2)
  assert.ok(fitted.total >= 8000 && fitted.total <= 8300)
  assert.deepEqual(fitted.dinners.map(dish => dish.ingredients), allocation.map(dish => dish.ingredients))
  assert.ok(fitted.dinners.every(dish => dish.name.startsWith("Freshly written dinner")))
  assert.deepEqual(validateAI(fitted, plan, { matchBudget: true }), fitted)
})
