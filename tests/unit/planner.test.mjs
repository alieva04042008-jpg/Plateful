import { test, before } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import catalogue from "../fixtures/catalogue.json" with { type: "json" }
import { configure, fresh, shop, generate, search, reconcile, valid } from "../../src/domain/planner.js"
import { report } from "../../src/features/exports.js"

before(() => configure(catalogue))
const single = () => ({
  ...fresh(),
  week: [2, null, null, null, null, null, null],
  schedule: ["cook", ...Array(6).fill("open")],
})

test("full, quick, restricted, partial, tight and empty weeks", () => {
  for (const budget of [1000, 2500, 6000, 10000])
    for (const diet of [0, 1, 2]) {
      const p = { ...fresh(), budget, diet, avoid: ["Soy", "Eggs"] }
      p.week = generate(p)
      assert.ok(valid(p))
      assert.ok(shop(p).total <= budget)
      assert.ok(p.week.every((i) => i !== null))
    }
  const p = { ...fresh(), schedule: ["out", "quick", "open", "quick", "open", "out", "quick"] }
  p.week = generate(p)
  assert.ok(valid(p))
  assert.equal(p.week.filter((i) => i !== null).length, 3)
  p.schedule.fill("open")
  p.week = generate(p)
  assert.equal(shop(p).total, 0)
})
test("combining search predicates, allergies, timing and true weekly impact", () => {
  const p = { ...single(), home: ["oil", "salt", "carrots"], avoid: ["Peanuts", "Fish / shellfish"] }
  const find = (q, filters = [], limit = "") => search(p, 1, "cook", q, filters, limit)
  assert.equal(find("PaSTA").length, 3)
  assert.ok(find("carrots").some((x) => x.r.name === "Lentils & rice"))
  assert.ok(find("15 min").every((x) => x.r.minutes === 15))
  assert.equal(find("almonds", ["20"]).length, 0)
  assert.deepEqual(
    find("tomato pasta", ["new"]).map((x) => x.r.name),
    ["Lentil pasta"],
  )
  const filtered = find("vegan", ["vegetarian", "vegan", "20", "30", "budget", "home", "new"])
  assert.ok(
    filtered.length > 0 &&
      filtered.every((x) => x.r.diet === 2 && x.r.minutes < 20 && x.r.ingredients.carrots),
  )
  assert.equal(find("peanut").length, 0)
  assert.equal(find("zzzz").length, 0)
  assert.equal(find("tuna").length, 0)
  assert.ok(find("€0.00").some((x) => x.r.name === "Tomato pasta"))
  assert.ok(find("", [], "0.00").every((x) => x.change <= 0))
  p.avoid.push("Wheat / gluten")
  assert.equal(find("pasta").length, 0)
  p.avoid = []
  p.budget = 1000
  p.home = []
  assert.ok(find("").some((x) => x.cost > 1000))
  assert.ok(find("", ["budget"]).every((x) => x.cost <= 1000))
})
test("combine packs before rounding and retain only purchases with the same pack count", () => {
  let p = single()
  p.checked = ["pasta", "tomato"]
  const next = structuredClone(p)
  next.schedule[1] = "cook"
  next.week[1] = 2
  reconcile(next, p)
  assert.deepEqual(next.checked, p.checked)
  assert.equal(shop(next).total, 194)
  const last = structuredClone(next)
  last.schedule[2] = "cook"
  last.week[2] = 2
  reconcile(last, next)
  assert.deepEqual(last.checked, ["pasta"])
  assert.equal(shop(last).total, 293)
  last.week[0] = null
  last.schedule[0] = "out"
  assert.equal(shop(last).total, 194)
  assert.equal(shop(last).items.find((x) => x.k === "tomato").q, 400)
})
test("calendar dates and folding, CSV escaping, skipped days and live costs", () => {
  const p = single()
  p.start = "2025-12-29"
  p.schedule[1] = "out"
  p.extras = [{ name: '=Été, "x"', k: "x-" + randomUUID(), price: 35, q: 2 }]
  const week = report(p),
    list = report(p, true)
  assert.match(week.csv, /Eating out/)
  assert.match(week.text, /Unplanned/)
  assert.match(week.ics, /DTEND;VALUE=DATE:20260105/)
  assert.equal(week.ics.match(/BEGIN:VEVENT/g).length, 7)
  assert.ok(list.ics.split("\r\n").every((s) => Buffer.byteLength(s) <= 75))
  assert.match(list.csv, /'=Été, ""x""/)
  assert.match(list.text, /€2.64/)
})
