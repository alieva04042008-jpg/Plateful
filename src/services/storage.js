import catalogue from "../data/catalogue.json" with { type: "json" }
import { configure, valid, shop } from "../domain/planner.js"
import { prepareAI, validateAI } from "../domain/ai.js"

export const storageKey = "plateful.browser.v1"
export function createBrowserStore({ storage, locks = globalThis.navigator?.locks, uuid = () => crypto.randomUUID() } = {}) {
  const backend = () => storage || globalThis.localStorage
  const empty = () => ({ version: 1, plan: null, recipes: [], nextId: 20, writes: [] })
  function read() {
    let text
    try { text = backend().getItem(storageKey) }
    catch { throw Error("Allow this website to use browser storage so it can save your plan.") }
    if (!text) return empty()
    try {
      const state = JSON.parse(text)
      if (state.version !== 1 || !Array.isArray(state.recipes) || !Array.isArray(state.writes) ||
          !Number.isInteger(state.nextId) || state.nextId < 20 || !(state.plan === null || typeof state.plan === "object")) throw Error()
      return state
    } catch { throw Error("The saved plan could not be read. Your browser data has been left unchanged.") }
  }
  function write(state) {
    try { backend().setItem(storageKey, JSON.stringify(state)) }
    catch { throw Error("Your browser couldn’t save this plan. Check its storage permissions or available space, then retry.") }
  }
  const lock = operation => locks?.request ? locks.request(storageKey, operation) : Promise.resolve().then(operation)
  const foods = state => ({ ingredients: catalogue.ingredients, recipes: [...catalogue.recipes, ...state.recipes] })
  return {
    async connect() { read() },
    async catalogue() { return structuredClone(foods(read())) },
    async loadWeek() { return structuredClone(read().plan) },
    async revision() {
      const plan = read().plan
      return plan ? { id: plan.id, revision: plan.revision } : null
    },
    async addRecipes(dinners, preferences) {
      return lock(() => {
        const state = read()
        const checked = validateAI({ dinners }, prepareAI(preferences, catalogue.ingredients), { matchBudget: true })
        if (!checked.dinners.length) return Array(7).fill(null)
        const week = Array(7).fill(null)
        for (const dish of checked.dinners) {
          const id = state.nextId++
          state.recipes.push({ id, name: dish.name, minutes: dish.minutes, instructions: dish.instructions, source: "ai",
            diet: Math.min(...dish.ingredients.map(item => catalogue.ingredients.find(product => product.id === item.id).diet)),
            recipe_ingredients: dish.ingredients.map(item => ({ recipe_id: id, ingredient_id: item.id, quantity: item.quantity })),
          })
          week[dish.day] = id
        }
        const keep = new Set([...(state.plan?.week || []), ...week])
        while (state.recipes.length > 200) {
          const index = state.recipes.findIndex(recipe => !keep.has(recipe.id))
          if (index < 0) break
          state.recipes.splice(index, 1)
        }
        write(state)
        return week
      })
    },
    async storeWeek(payload, expected, writeId) {
      return lock(() => {
        const state = read()
        const previous = state.writes.find(item => item.key === writeId)
        if (previous) return structuredClone(previous.result)
        if (expected !== (state.plan?.revision || 0) || (state.plan && payload.id !== state.plan.id)) throw Error("Stale plan. Load the saved version before editing.")
        prepareAI(payload, catalogue.ingredients)
        configure(foods(state))
        if (!Array.isArray(payload.week) || !Array.isArray(payload.checked) || !Array.isArray(payload.removed) || !valid(payload))
          throw Error("This dinner conflicts with preferences or the recipe catalogue.")
        const basket = shop(payload)
        if (basket.total !== payload.total) throw Error("Prices changed. Reload the plan and try again.")
        const result = { id: state.plan?.id || uuid(), revision: expected + 1 }
        const fields = ["budget", "start", "diet", "notes", "avoid", "home", "week", "schedule", "extras", "removed", "checked"]
        state.plan = { ...structuredClone(Object.fromEntries(fields.map(key => [key, payload[key]]))), ...result,
          savedCounts: Object.fromEntries(basket.items.map(item => [item.k, item.count])) }
        state.writes.push({ key: writeId, result })
        state.writes = state.writes.slice(-30)
        write(state)
        return result
      })
    },
    async deleteWeek(id, expected) {
      return lock(() => {
        const state = read()
        if (state.plan?.id !== id || state.plan.revision !== expected) throw Error("Stale plan. Load the saved version before deleting.")
        state.plan = null
        state.writes = []
        write(state)
      })
    },
  }
}
const store = createBrowserStore()
export const connect = (...args) => store.connect(...args)
export const catalogueData = (...args) => store.catalogue(...args)
export { catalogueData as catalogue }
export const loadWeek = (...args) => store.loadWeek(...args)
export const revision = (...args) => store.revision(...args)
export const addRecipes = (...args) => store.addRecipes(...args)
export const storeWeek = (...args) => store.storeWeek(...args)
export const deleteWeek = (...args) => store.deleteWeek(...args)
