import { spendingRange } from "./planner.js"
import { portionLimit, priceQuantities, validateAI } from "./ai.js"

const proteins = {
  salmon: [150, 200, 250, 300], tuna: [120, 180, 240], tofu: [200, 250, 300, 350],
  eggs: [2, 3, 4], lentils: [150, 200, 250, 300], chickpeas: [150, 200, 250, 300],
}
const garnishes = ["cheese", "nuts"]
const amount = (product, quantity) => quantity * (product.unit === "eggs" ? 60 : 1)

function alternatives(dish, plan) {
  const allowed = new Map(plan.available.map(product => [product.id, product]))
  if (!Array.isArray(dish?.ingredients) || dish.ingredients.some(item => !allowed.has(item?.id) || !Number.isInteger(item.quantity) || item.quantity < 1)) return []
  if (new Set(dish.ingredients.map(item => item.id)).size !== dish.ingredients.length) return []
  const preferred = new Set(dish.ingredients.filter(item => Object.hasOwn(proteins, item.id)).map(item => item.id))
  const base = dish.ingredients.filter(item => !Object.hasOwn(proteins, item.id) && !garnishes.includes(item.id))
    .map(item => ({ id: item.id, quantity: Math.min(item.quantity, portionLimit(allowed.get(item.id))) }))
  if (!base.length) return []
  const baseSize = base.reduce((sum, item) => sum + amount(allowed.get(item.id), item.quantity), 0)
  const scale = Math.min(1, 490 / baseSize)
  for (const item of base) item.quantity = Math.max(1, Math.floor(item.quantity * scale))
  const cheese = allowed.has("cheese") ? [0, 50, 100, 150] : [0]
  const nuts = allowed.has("nuts") ? [0, 30, 60] : [0]
  const result = []
  for (const [protein, portions] of Object.entries(proteins)) {
    if (!allowed.has(protein)) continue
    for (const quantity of portions) for (const feta of cheese) for (const almonds of nuts) {
      const ingredients = [...base, { id: protein, quantity },
        ...(feta ? [{ id: "cheese", quantity: feta }] : []), ...(almonds ? [{ id: "nuts", quantity: almonds }] : [])]
      if (ingredients.length < 2 || ingredients.length > 12 ||
          ingredients.reduce((sum, item) => sum + amount(allowed.get(item.id), item.quantity), 0) > 1000) continue
      result.push({ dish: { ...dish, ingredients }, protein, preference: preferred.has(protein) ? 3 : 0 })
    }
  }
  return result
}

// Price real recipe ingredients before asking the model for final instructions.
// Each candidate is a complete single dinner, not an unused shopping-list item.
export function fitIngredientsToTarget(result, plan) {
  if (!Array.isArray(result?.dinners) || result.dinners.length !== plan.active.length) return null
  if (result.dinners.some(dish => !dish || !Number.isInteger(dish.day) || !plan.active.includes(dish.day))) return null
  const days = new Map(result.dinners.map(dish => [dish.day, dish]))
  if (days.size !== plan.active.length || plan.active.some(day => !days.has(day))) return null
  const options = plan.active.map(day => alternatives(days.get(day), plan))
  if (options.some(list => !list.length)) return null
  const target = spendingRange(plan)
  const initial = new Map()
  for (const item of plan.extras) initial.set(item.k, item.q)
  if (priceQuantities(initial, plan) > target.max) return null
  let states = [{ quantities: initial, dinners: [], counts: {}, score: 0, total: priceQuantities(initial, plan) }]
  for (const list of options) {
    const buckets = new Map()
    for (const state of states) for (const option of list) {
      const quantities = new Map(state.quantities)
      for (const item of option.dish.ingredients) quantities.set(item.id, (quantities.get(item.id) || 0) + item.quantity)
      const total = priceQuantities(quantities, plan)
      if (total > target.max) continue
      const repeats = state.counts[option.protein] || 0
      // Equal pack totals can hide very different quantities. Keep the more
      // valuable allocation so later dinners can still reach higher targets.
      const value = [...quantities].reduce((sum, [id, quantity]) => {
        const product = plan.products.get(id)
        return sum + (!product || plan.home.includes(id) ? 0 : quantity * product.price_cents / product.pack_size)
      }, 0)
      const next = { quantities, total, value, dinners: [...state.dinners, option.dish],
        counts: { ...state.counts, [option.protein]: repeats + 1 }, score: state.score + option.preference - repeats * 3 }
      const key = Math.floor(total / 25)
      const bucket = buckets.get(key) || []
      bucket.push(next)
      bucket.sort((a, b) => b.score - a.score || b.value - a.value)
      if (bucket.length > 4) bucket.length = 4
      buckets.set(key, bucket)
    }
    states = [...buckets.values()].flat()
    if (!states.length) return null
  }
  const center = (target.min + target.max) / 2
  const matches = states.filter(state => state.total >= target.min)
    .sort((a, b) => b.score - a.score || Math.abs(a.total - center) - Math.abs(b.total - center))
  for (const match of matches) {
    try { return validateAI({ dinners: match.dinners }, plan, { matchBudget: true }) }
    catch {}
  }
  return null
}
