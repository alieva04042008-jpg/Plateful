// The catalogue comes from the authenticated relational read, never a fallback menu.
export let products = {},
  recipes = [],
  allergens = []
export const days = "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split(" ")
export const diets = ["No restrictions", "Vegetarian", "Vegan"]
export const budgetMin = 3500
export const budgetMax = 10000
export const budgetTolerance = 300
export function spendingRange(plan) {
  const cooking = plan.schedule.some(status => ["cook", "quick"].includes(status))
  return { min: cooking ? Math.max(0, plan.budget - budgetTolerance) : 0, max: plan.budget }
}
export const modes = {
  cook: "Cook at home",
  quick: "Quick meal",
  out: "Eating out",
  open: "Leave unplanned",
}
export function configure(data) {
  products = Object.fromEntries(data.ingredients.map((i) => [i.id, i]))
  allergens = [...new Set(data.ingredients.map((i) => i.allergen).filter(Boolean))].sort()
  recipes = []
  for (const r of data.recipes) {
    recipes[r.id] = {
      ...r,
      ingredients: Object.fromEntries(r.recipe_ingredients.map((i) => [i.ingredient_id, i.quantity])),
    }
  }
}
export const money = (n) => "€" + (n / 100).toFixed(2)
export const weekly = (n) => "€" + n / 100 + "/week"
export const delta = (n) => (n < 0 ? "−" : n > 0 ? "+" : "") + money(Math.abs(n))
export const unit = (n, u) =>
  n === 1000 && u === "g" ? "1 kg" : n + " " + (n === 1 && u.endsWith("s") ? u.slice(0, -1) : u)
export function dateAt(start, d = 0) {
  const date = new Date(start + "T12:00:00Z")
  date.setUTCDate(date.getUTCDate() + d)
  return date.toISOString().slice(0, 10)
}
export function monday() {
  const t = new Date()
  const today = new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  return dateAt(today, -((t.getDay() + 6) % 7))
}
export const fresh = () => ({
  id: null,
  revision: 0,
  start: monday(),
  budget: budgetMin,
  diet: 0,
  notes: "",
  avoid: [],
  home: ["oil", "salt"],
  schedule: Array(7).fill("cook"),
  week: Array(7).fill(null),
  extras: [],
  removed: [],
  checked: [],
})
export function toggle(a, k, on) {
  if (on && !a.includes(k)) a.push(k)
  if (!on && a.includes(k)) a.splice(a.indexOf(k), 1)
}
// Pool quantities before rounding. Manual lines for catalogue ingredients join the same pool.
export function basket(plan, settings) {
  const need = new Map(),
    items = [],
    pantry = [],
    removed = []
  let total = 0
  const add = (k, q) => need.set(k, (need.get(k) || 0) + q)
  for (const id of plan)
    if (id !== null) for (const [k, q] of Object.entries(recipes[id].ingredients)) add(k, q)
  for (const { k, q } of settings.extras) add(k, q)
  for (const [k, q] of need) {
    const extra = settings.extras.find((x) => x.k === k)
    const {
      name,
      pack_size: size,
      unit: u,
      price_cents: price,
      category,
    } = products[k] || {
      name: extra.name,
      pack_size: 1,
      unit: "items",
      price_cents: extra.price,
      category: "Other",
    }
    const count = Math.ceil(q / size),
      cost = count * price
    const line = { k, q, name, size, u, count, cost, price, category, extra: extra?.q || 0 }
    if (settings.home.includes(k)) pantry.push(line)
    else if (settings.removed.includes(k)) removed.push(line)
    else {
      items.push(line)
      total += cost
    }
  }
  return { items, pantry, removed, total }
}
export const shop = (p) => basket(p.week, p)
export function reconcile(p, old) {
  const next = shop(p)
  const counts = old ? Object.fromEntries(shop(old).items.map((a) => [a.k, a.count])) : p.savedCounts
  p.checked = p.checked.filter((k) =>
    next.items.some((a) => a.k === k && (!counts || counts[k] === a.count)),
  )
  p.removed = next.removed.map((a) => a.k)
  delete p.savedCounts
  return p
}
export function safe(p, r, status) {
  return (
    !!r &&
    r.diet >= p.diet &&
    (status !== "quick" || r.minutes <= 20) &&
    !Object.keys(r.ingredients).some((k) => p.avoid.includes(products[k].allergen))
  )
}
export function valid(p) {
  return (
    p.week.length === 7 &&
    p.schedule.length === 7 &&
    p.week.every((id, d) => {
      const s = p.schedule[d]
      return ["out", "open"].includes(s)
        ? id === null
        : ["cook", "quick"].includes(s) && safe(p, recipes[id], s)
    })
  )
}
export function allowed(p, status) {
  if (["open", "out"].includes(status)) return [null]
  return recipes.filter((r) => safe(p, r, status)).map((r) => r.id)
}
// Original Plateful beam search, with null slots for nights away and an optional
// preference for keeping existing recipes when editing settings.
export function generate(p, keep = false) {
  const options = p.schedule.map((s) => allowed(p, s))
  if (options.some((row) => !row.length)) return null
  const first = []
  for (let d = 0; d < 7; d++) {
    const choices = options[d].filter((i) => !first.includes(i))
    first.push(
      keep && options[d].includes(p.week[d])
        ? p.week[d]
        : choices.includes(d)
          ? d
          : (choices[0] ?? options[d][0]),
    )
  }
  if (basket(first, p).total <= p.budget) return first
  let states = [[]]
  for (let d = 0; d < 7; d++) {
    const seen = new Set(),
      next = []
    for (const a of states)
      for (const id of options[d]) {
        const b = a.concat(id),
          key = b
            .slice()
            .sort((x, y) => (x ?? -1) - (y ?? -1))
            .join(",")
        if (seen.has(key)) continue
        seen.add(key)
        const cost = basket(b, p).total
        if (cost <= p.budget) next.push({ b, cost, unique: new Set(b).size })
      }
    next.sort((a, b) => b.unique - a.unique || a.cost - b.cost)
    // Keep some of the lowest-cost states even if they repeat a dinner.
    states = [
      ...new Set([...next.slice(0, 90), ...next.sort((a, b) => a.cost - b.cost).slice(0, 10)]),
    ].map((o) => o.b)
  }
  if (states.length) return states[0]
  let best = null,
    minimum = Infinity
  for (const r of recipes.filter(Boolean)) {
    const repeated = options.map((row) => (row[0] === null ? null : r.id))
    if (repeated.some((id, d) => !options[d].includes(id))) continue
    const cost = basket(repeated, p).total
    if (cost < minimum && cost <= p.budget) {
      best = repeated
      minimum = cost
    }
  }
  return best
}
export function search(p, d, status, query = "", filters = [], maxImpact = "") {
  const current = shop(p).total
  const on = (k) => filters.includes(k)
  const text = query.toLowerCase().trim().replaceAll(",", ".")
  const time = text.match(/(?:under\s*|<\s*)?(\d+)\s*(?:min(?:ute)?s?|m)\b/)
  const impact = text.match(/([+\-−]?)€\s*(\d+(?:\.\d+)?)/)
  const words = text
    .replace(time?.[0] || "", "")
    .replace(impact?.[0] || "", "")
    .split(/\s+/)
    .filter(Boolean)
  const results = []
  for (const id of allowed(p, status)) {
    if (id == null) continue
    const r = recipes[id],
      keys = Object.keys(r.ingredients)
    const haystack = [
      r.name,
      ...keys,
      ...keys.map((k) => products[k].name),
      r.diet >= 1 ? "vegetarian" : "",
      r.diet === 2 ? "vegan" : "",
      r.minutes + " min",
    ]
      .join(" ")
      .toLowerCase()
    if (!words.every((w) => haystack.includes(w))) continue
    if (time && (/^(under|<)/.test(time[0]) ? r.minutes >= +time[1] : r.minutes !== +time[1])) continue
    if (
      (on("vegetarian") && r.diet < 1) ||
      (on("vegan") && r.diet < 2) ||
      (on("20") && r.minutes >= 20) ||
      (on("30") && r.minutes >= 30)
    )
      continue
    if (on("home") && !keys.some((k) => p.home.includes(k) && k !== "oil" && k !== "salt")) continue
    const planned = p.week.flatMap((v, i) => (v === id ? [i] : []))
    if (on("new") && planned.length) continue
    const plan = p.week.slice()
    plan[d] = id
    const cost = basket(plan, p).total,
      change = cost - current
    if (
      (on("budget") && cost > p.budget) ||
      (maxImpact !== "" && change > Math.round(Number(maxImpact) * 100))
    )
      continue
    if (
      impact &&
      change !== Math.round(Number(impact[2]) * 100) * (["-", "−"].includes(impact[1]) ? -1 : 1)
    )
      continue
    results.push({ r, cost, change, planned })
  }
  return results.sort(
    (a, b) =>
      Number(a.planned.length > 0) - Number(b.planned.length > 0) ||
      a.change - b.change ||
      a.r.name.localeCompare(b.r.name),
  )
}
