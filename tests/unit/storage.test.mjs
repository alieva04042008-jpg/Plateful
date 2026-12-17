import { test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createBrowserStore, storageKey } from "../../src/services/storage.js"
import { configure, fresh, generate, shop } from "../../src/domain/planner.js"

const memory = () => {
  const values = new Map()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
}
async function draft(store, changes = {}) {
  configure(await store.catalogue())
  const plan = { ...fresh(), ...changes }
  plan.week = generate(plan)
  return { ...plan, total: shop(plan).total }
}

test("browser plans survive reload, retry once, reject stale writes and preserve shopping progress", async () => {
  const backend = memory(), store = createBrowserStore({ storage: backend })
  await store.connect()
  assert.equal(await store.loadWeek(), null)
  const plan = await draft(store, { notes: "A varied week." })
  plan.checked = [shop(plan).items[0].k]
  plan.apiKey = "a-key-that-must-not-be-saved"
  const writeId = randomUUID()
  const result = await store.storeWeek(plan, 0, writeId)
  assert.equal(result.revision, 1)
  assert.deepEqual(await store.storeWeek(plan, 0, writeId), result)
  const reloaded = createBrowserStore({ storage: backend })
  const saved = await reloaded.loadWeek()
  assert.equal(saved.notes, plan.notes)
  assert.deepEqual(saved.checked, plan.checked)
  assert.ok(saved.savedCounts[plan.checked[0]] > 0)
  assert.deepEqual(await reloaded.revision(), result)
  assert.ok(!backend.getItem(storageKey).includes(plan.apiKey))
  await assert.rejects(reloaded.storeWeek(plan, 0, randomUUID()), /Stale plan/)
  await assert.rejects(reloaded.deleteWeek(result.id, 0), /Stale plan/)
  await reloaded.deleteWeek(result.id, 1)
  assert.equal(await store.loadWeek(), null)
})

test("failed validation, unavailable storage and quota errors do not overwrite saved data", async () => {
  const backend = memory(), store = createBrowserStore({ storage: backend })
  const plan = await draft(store)
  const result = await store.storeWeek(plan, 0, randomUUID())
  const before = backend.getItem(storageKey)
  await assert.rejects(store.storeWeek({ ...plan, ...result, total: plan.total + 1 }, 1, randomUUID()), /Prices changed/)
  await assert.rejects(store.storeWeek({ ...plan, ...result, budget: 3400 }, 1, randomUUID()), /between €35 and €100/)
  assert.equal(backend.getItem(storageKey), before)
  const set = backend.setItem
  backend.setItem = () => { throw Error("Quota exceeded") }
  await assert.rejects(store.storeWeek({ ...plan, ...result }, 1, randomUUID()), /couldn’t save/)
  assert.equal(backend.getItem(storageKey), before)
  backend.setItem = set
  backend.setItem(storageKey, "{broken")
  await assert.rejects(store.loadWeek(), /could not be read/)
  assert.equal(backend.getItem(storageKey), "{broken")
})

test("complete AI recipes are priced, stored privately in the browser and restored without an API", async () => {
  const backend = memory(), store = createBrowserStore({ storage: backend })
  const plan = { ...fresh(), budget: 3600 }
  const dinners = Array.from({ length: 7 }, (_, day) => ({ day, name: "Salmon dinner " + day, minutes: 20,
    instructions: ["Cook the rice in water.", "Cook the salmon and serve with the rice."],
    ingredients: [{ id: "salmon", quantity: 150 }, { id: "rice", quantity: 80 }],
  }))
  const week = await store.addRecipes(dinners, plan)
  assert.deepEqual(week, [20, 21, 22, 23, 24, 25, 26])
  assert.equal(await store.loadWeek(), null)
  configure(await store.catalogue())
  const payload = { ...plan, week }
  payload.total = shop(payload).total
  assert.equal(payload.total, 3591)
  await store.storeWeek(payload, 0, randomUUID())
  const restored = createBrowserStore({ storage: backend })
  const data = await restored.catalogue()
  assert.equal(data.recipes.length, 27)
  assert.deepEqual(data.recipes.at(-1).instructions, dinners.at(-1).instructions)
  const saved = await restored.loadWeek()
  configure(data)
  assert.equal(shop(saved).total, 3591)
  const before = backend.getItem(storageKey)
  await assert.rejects(restored.addRecipes(dinners.map(dish => ({ ...dish, ingredients: [{ id: "pasta", quantity: 100 }, { id: "tomato", quantity: 200 }] })), plan), /below your/)
  assert.equal(backend.getItem(storageKey), before)
})
