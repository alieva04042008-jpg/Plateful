import { test, before } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createClient } from "@supabase/supabase-js"
import { configure, fresh, shop, recipes } from "../../src/domain/planner.js"
const url = process.env.TEST_URL || "http://127.0.0.1:3000"
let a, b, key
const read = ({ error, data }) => {
  assert.ifError(error)
  return data
}
async function client() {
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, storageKey: randomUUID() },
  })
  read(await db.auth.signInAnonymously())
  return db
}
before(async () => {
  const cfg = await (await fetch(url + "/config.json")).json()
  assert.equal(cfg.url, null, "Run integration tests against the local project.")
  key = cfg.key
  a = await client()
  b = await client()
  configure({
    ingredients: read(await a.from("ingredients").select("*").order("name")),
    recipes: read(await a.from("recipes").select("*,recipe_ingredients(*)").order("id")),
  })
})
const save = (db, p, expected = 0, write_id = randomUUID()) =>
  db.rpc("save_week", { payload: { ...p, total: shop(p).total }, expected, write_id })
const joined = async (db) =>
  read(await db.from("meal_plans").select("*,meal_plan_entries(*),shopping_list_items(*)"))
const single = () => ({
  ...fresh(),
  week: [2, null, null, null, null, null, null],
  schedule: ["cook", ...Array(6).fill("open")],
})

test("real catalogue, many-to-many quantities and package prices", async () => {
  assert.equal(recipes.length, 20)
  assert.equal(read(await a.from("ingredients").select("id")).length, 21)
  assert.equal(read(await a.from("recipe_ingredients").select("recipe_id")).length, 98)
  assert.deepEqual(recipes[2].ingredients, { oil: 5, pasta: 100, tomato: 200, salt: 1 })
  assert.equal(shop(single()).total, 194)
})
test("create, read, retry, update, conflict handling, access isolation and cascade delete", async () => {
  const p = single(),
    key = randomUUID()
  const inserted = read(await save(a, p, 0, key))
  assert.deepEqual(read(await save(a, p, 0, key)), inserted)
  const [{ id, meal_plan_entries: days, shopping_list_items: lines }] = await joined(a)
  assert.equal(id, inserted.id)
  assert.equal(days.length, 7)
  assert.equal(lines.length, 4)
  assert.equal(lines.find((i) => i.ingredient_id === "tomato").required_qty, 200)
  assert.equal(
    lines.reduce((sum, i) => sum + i.packs * i.price_cents, 0),
    194,
  )
  assert.equal((await joined(b)).length, 0)
  for (const table of ["shopping_list_items", "meal_plan_entries"])
    assert.equal(read(await b.from(table).select("*")).length, 0)
  assert.ok((await a.from("meal_plans").insert({ budget_cents: 2000 })).error)
  assert.ok((await a.from("recipes").insert({ id: 42 })).error)
  p.id = id
  assert.ok((await save(b, p, 1)).error)
  await b.rpc("delete_week", { plan: id, expected: 1 })
  assert.equal((await joined(a)).length, 1)
  p.week[0] = 10
  p.avoid = ["Fish / shellfish"]
  assert.match((await save(a, p, 1)).error.message, /conflicts/)
  assert.equal((await joined(a))[0].revision, 1)
  p.avoid = []
  p.checked = ["pasta"]
  p.schedule[1] = "out"
  const updated = read(await save(a, p, 1))
  assert.equal(updated.revision, 2)
  assert.equal(updated.total, 429)
  assert.equal(
    (await joined(a))[0].shopping_list_items.find((i) => i.ingredient_id === "pasta").checked,
    true,
  )
  assert.match((await save(a, p, 1)).error.message, /Stale plan/)
  assert.ok(
    (await a.rpc("save_week", { payload: { ...p, total: 1 }, expected: 2, write_id: randomUUID() }))
      .error,
  )
  assert.equal((await joined(a))[0].revision, 2)
  read(await a.rpc("delete_week", { plan: id, expected: 2 }))
  assert.deepEqual(await joined(a), [])
  for (const table of ["shopping_list_items", "meal_plan_entries"])
    assert.deepEqual(read(await a.from(table).select("*")), [])
})
test("€35–€100 budgets and private AI recipes retain ownership, dietary checks and transaction integrity", async () => {
  const dish = {
    day: 0, name: "AI egg and carrot pan", minutes: 15,
    instructions: ["Cook the grated carrot with a little water.", "Stir in the eggs and cook until set."],
    ingredients: [{ id: "eggs", quantity: 2 }, { id: "carrots", quantity: 100 }],
  }
  const [{ id }] = read(await a.rpc("create_ai_recipes", { dishes: [dish] }))
  const [recipe] = read(await a.from("recipes").select("*").eq("id", id))
  assert.equal(recipe.diet, 1, "Diet is derived from the real ingredient metadata")
  assert.deepEqual(read(await b.from("recipes").select("*").eq("id", id)), [])
  assert.deepEqual(read(await b.from("recipe_ingredients").select("*").eq("recipe_id", id)), [])
  configure({
    ingredients: read(await a.from("ingredients").select("*")),
    recipes: read(await a.from("recipes").select("*,recipe_ingredients(*)")),
  })
  const p = { ...single(), budget: 10000, notes: "More vegetables throughout the week.", week: [id, ...Array(6).fill(null)] }
  const inserted = read(await save(a, p))
  assert.equal((await joined(a))[0].budget_cents, 10000)
  assert.equal((await joined(a))[0].ai_notes, p.notes)
  assert.match((await save(b, p)).error.message, /conflicts/)
  assert.deepEqual(await joined(b), [])
  p.id = inserted.id
  const originalNotes = p.notes
  p.notes = "x".repeat(501)
  assert.match((await save(a, p, 1)).error.message, /Invalid preferences/)
  assert.equal((await joined(a))[0].ai_notes, originalNotes)
  p.notes = originalNotes
  p.budget = 3499
  assert.ok((await save(a, p, 1)).error, "The database must reject amounts below €35")
  p.budget = 10001
  assert.ok((await save(a, p, 1)).error, "The database must reject amounts above €100")
  p.budget = 10000
  p.avoid = ["Eggs"]
  assert.match((await save(a, p, 1)).error.message, /conflicts/)
  const before = read(await a.from("recipes").select("id")).length
  const rejected = await a.rpc("create_ai_recipes", { dishes: [dish, { ...dish, ingredients: [{ id: "unknown", quantity: 1 }, { id: "rice", quantity: 80 }] }] })
  assert.ok(rejected.error)
  assert.equal(read(await a.from("recipes").select("id")).length, before, "A rejected batch must roll back every new recipe")
  p.avoid = []
  p.budget = 3500
  const minimum = read(await save(a, p, 1))
  assert.equal((await joined(a))[0].budget_cents, 3500)
  read(await a.rpc("delete_week", { plan: inserted.id, expected: minimum.revision }))
})
