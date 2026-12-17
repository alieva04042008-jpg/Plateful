import { createClient } from "@supabase/supabase-js"
let db, owner
function read({ data, error }) {
  if (error) throw error
  return data
}
export async function connect() {
  if (!db) {
    const cfg = await (await fetch("/config.json", { signal: AbortSignal.timeout(10000) })).json()
    db = createClient(cfg.url || location.origin, cfg.key, {
      auth: { detectSessionInUrl: false, storageKey: "plateful.session." + (cfg.url || "local") },
      global: {
        fetch: (input, opts = {}) =>
          fetch(input, {
            ...opts,
            signal: AbortSignal.any([
              AbortSignal.timeout(14000),
              ...(opts.signal ? [opts.signal] : []),
            ]),
          }),
      },
    })
  }
  let { session } = read(await db.auth.getSession())
  if (!session) ({ session } = read(await db.auth.signInAnonymously()))
  owner = session.user.id
  return owner
}
export async function catalogue() {
  const [foods, dishes] = await Promise.all([
    db.from("ingredients").select("*").order("name"),
    db.from("recipes").select("*,recipe_ingredients(ingredient_id,quantity)").order("id"),
  ])
  const ingredients = read(foods),
    recipes = read(dishes)
  if (!ingredients.length || !recipes.length || recipes.some((r) => !r.recipe_ingredients.length))
    throw Error("Missing catalogue")
  return { ingredients, recipes }
}
export async function accessToken() {
  const { session } = read(await db.auth.getSession())
  if (!session) throw Error("Your session expired. Reload the planner.")
  return session.access_token
}
export async function loadWeek() {
  const data = read(
    await db
      .from("meal_plans")
      .select("*,meal_plan_entries(*),shopping_list_items(*)")
      .eq("owner_id", owner)
      .maybeSingle(),
  )
  if (!data) return null
  const entries = data.meal_plan_entries.sort((a, b) => a.day_index - b.day_index),
    lines = data.shopping_list_items
  if (entries.length !== 7) throw Error("Incomplete week")
  return {
    id: data.id,
    revision: data.revision,
    budget: data.budget_cents,
    start: data.week_start,
    diet: data.diet,
    notes: data.ai_notes || "",
    avoid: data.avoid,
    home: data.home,
    week: entries.map((e) => e.recipe_id),
    schedule: entries.map((e) => e.status),
    extras: lines
      .filter((i) => i.extra_qty)
      .map((i) => ({ k: i.item_key, q: i.extra_qty, name: i.name, price: i.price_cents })),
    removed: lines.filter((i) => i.status === "removed").map((i) => i.item_key),
    checked: lines.filter((i) => i.checked).map((i) => i.item_key),
    savedCounts: Object.fromEntries(lines.map((i) => [i.item_key, i.packs])),
  }
}
export async function revision() {
  return read(await db.from("meal_plans").select("id,revision").eq("owner_id", owner).maybeSingle())
}
export async function storeWeek(payload, expected, write_id) {
  return read(await db.rpc("save_week", { payload, expected, write_id }))
}
export async function deleteWeek(plan, expected) {
  return read(await db.rpc("delete_week", { plan, expected }))
}
