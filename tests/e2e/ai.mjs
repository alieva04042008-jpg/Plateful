import { chromium } from "playwright-core"
import assert from "node:assert/strict"
import { prepareAI, validateAI } from "../../src/domain/ai.js"

const url = process.env.TEST_URL || "http://127.0.0.1:3000"
const cfg = await (await fetch(url + "/config.json")).json()
assert.equal(cfg.url, null, "Use local Supabase for browser tests.")
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium" })
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const errors = []
page.on("pageerror", error => errors.push(error.message))
page.setDefaultTimeout(10000)
const click = action => page.locator(`[data-act="${action}"]`).first().click()
const schedule = ["cook", "quick", "out", "cook", "open", "quick", "cook"]
const notes = "More vegetables and no repeating dinners."
let attempts = 0, captured, total
try {
  await page.goto(url)
  await page.waitForSelector("#amount")
  assert.equal(await page.inputValue("#amount"), "35")
  assert.equal(await page.locator("#amount").getAttribute("min"), "35")
  assert.equal(await page.locator("#range").getAttribute("min"), "35")
  await click("minus")
  assert.equal(await page.inputValue("#amount"), "35")
  await page.fill("#amount", "20")
  await page.locator("#amount").press("Tab")
  assert.equal(await page.inputValue("#amount"), "35")
  assert.equal(await page.inputValue("#range"), "35")
  await page.fill("#amount", "100")
  await page.locator("#amount").press("Tab")
  await click("plus")
  assert.equal(await page.inputValue("#amount"), "100")
  assert.equal(await page.inputValue("#range"), "100")
  assert.equal(await page.locator("#range").getAttribute("max"), "100")
  assert.equal(await page.locator("#spending-target").innerText(), "€97.00–€100.00")
  await page.fill("#amount", "83")
  await page.locator("#amount").press("Tab")
  assert.equal(await page.locator("#spending-target").innerText(), "€80.00–€83.00")
  await page.fill("#amount", "35")
  await page.locator("#amount").press("Tab")
  await click("next")
  await page.selectOption("#diet", "2")
  await page.click('[data-act="pick"][data-key="avoid"]')
  await page.check('input[value="Peanuts"]')
  await click("apply")
  await page.click('[data-act="pick"][data-key="home"]')
  await page.check('input[value="carrots"]')
  await click("apply")
  await click("next")
  await page.fill("#start", "2027-01-04")
  for (let day = 0; day < 7; day++) await page.selectOption(`[data-schedule="${day}"]`, schedule[day])
  await page.fill("#plan-notes", notes)
  assert.match(await page.locator('[data-act="next"]').innerText(), /with AI/)
  for (const width of [320, 390, 1366]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Setup overflow at " + width)
  }
  await page.route("**/api/ai/status", route => route.fulfill({ json: { configured: false, provider: "Gemini" } }))
  await click("next")
  await page.waitForFunction(() => document.querySelector("#ai-status").textContent.includes("isn’t connected"))
  assert.ok(await page.locator("#ai-submit").isDisabled())
  assert.equal(await page.locator(".meal").count(), 0, "The main action must not silently generate catalogue meals")
  assert.match(await page.locator(".ai-selections").innerText(), /2027-01-04/)
  assert.match(await page.locator(".ai-selections").innerText(), /Vegan/)
  assert.match(await page.locator(".ai-selections").innerText(), /Peanuts/)
  assert.match(await page.locator(".ai-selections").innerText(), /Carrots/)
  assert.ok((await page.locator(".ai-selections").innerText()).includes(notes))
  assert.equal(await page.locator(".ai-schedule li").count(), 7)
  await click("close")
  assert.equal(await page.inputValue("#plan-notes"), notes)
  await page.unroute("**/api/ai/status")
  await page.route("**/api/ai/status", route => route.fulfill({ json: { configured: true, provider: "Gemini" } }))
  // Model output is controlled; private recipes and the saved week use real local RPCs.
  await page.route("**/api/ai/generate", async route => {
    captured = route.request().postDataJSON()
    assert.equal(captured.budget, 3500)
    assert.equal(captured.start, "2027-01-04")
    assert.equal(captured.diet, 2)
    assert.deepEqual(captured.avoid, ["Peanuts"])
    assert.deepEqual([...captured.home].sort(), ["carrots", "oil", "salt"])
    assert.deepEqual(captured.schedule, schedule)
    assert.equal(captured.notes, notes)
    assert.ok(captured.week.every(id => id === null), "No catalogue plan should be generated first")
    if (++attempts === 1) return route.fulfill({ status: 422, json: { error: "The AI menu is below your spending target. Try again." } })
    const headers = { Authorization: route.request().headers().authorization, apikey: cfg.key }
    const portions = [
      { tofu: 250, spinach: 200, coconut: 200, rice: 80, nuts: 40, onion: 50, curry: 3, oil: 5, salt: 1, tomato: 100 },
      { lentils: 250, carrots: 150, nuts: 40, spinach: 100, tomato: 150, oil: 5, salt: 1 },
      { pasta: 100, tomato: 200, spinach: 100, nuts: 40, onion: 50, coconut: 100, oil: 5, salt: 1 },
      { tofu: 250, peas: 150, carrots: 150, nuts: 40, lentils: 200, oil: 5, salt: 1 },
      { chickpeas: 200, potato: 200, coconut: 200, spinach: 150, nuts: 40, onion: 50, curry: 3, oil: 5, salt: 1, tofu: 150 },
    ]
    const active = [0, 1, 3, 5, 6]
    const dishes = active.map((day, index) => ({
      day, name: "AI weekly dinner " + day, minutes: schedule[day] === "quick" ? 15 : 25,
      instructions: ["Prepare the listed ingredients with water.", "Cook until ready and serve the dinner."],
      ingredients: Object.entries(portions[index]).map(([id, quantity]) => ({ id, quantity })),
    }))
    const foods = await (await page.request.get(url + "/rest/v1/ingredients?select=*", { headers })).json()
    total = validateAI({ dinners: dishes }, prepareAI(captured, foods), { matchBudget: true }).total
    const created = await page.request.post(url + "/rest/v1/rpc/create_ai_recipes", { headers, data: { dishes } })
    assert.ok(created.ok(), await created.text())
    const week = Array(7).fill(null)
    for (const assignment of await created.json()) week[assignment.day] = assignment.id
    await route.fulfill({ json: { week, total } })
  })
  // The primary button starts AI generation automatically after all choices.
  await click("next")
  await page.waitForSelector("#ai-error:not(:empty)")
  assert.equal(attempts, 1)
  assert.match(await page.locator("#ai-error").innerText(), /below your spending target/)
  assert.ok(await page.locator("dialog[open]").isVisible())
  for (const width of [320, 390, 1366]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "AI summary overflow at " + width)
  }
  await click("ai-generate")
  await page.waitForFunction(() => document.querySelector("#sync").textContent === "Saved")
  assert.equal(await page.locator("dialog[open]").count(), 0)
  assert.equal(attempts, 2)
  assert.equal(await page.locator(".meal").count(), 7)
  for (const day of [0, 1, 3, 5, 6]) assert.match(await page.locator(".meal").nth(day).innerText(), new RegExp("AI weekly dinner " + day))
  assert.match(await page.locator(".meal").nth(2).innerText(), /Eating out/)
  assert.match(await page.locator(".meal").nth(4).innerText(), /Unplanned/)
  assert.match(await page.locator("aside").innerText(), /€35\/week/)
  assert.match(await page.locator("aside").innerText(), /€32.00–€35.00/)
  assert.ok(total >= 3200 && total <= 3500)
  assert.equal(await page.locator(".total").innerText(), "€" + (total / 100).toFixed(2))
  await page.reload()
  await page.waitForSelector(".meal")
  for (const day of [0, 1, 3, 5, 6]) assert.match(await page.locator(".meal").nth(day).innerText(), new RegExp("AI weekly dinner " + day))
  await click("edit")
  await click("next")
  assert.equal(await page.inputValue("#diet"), "2")
  await click("next")
  assert.equal(await page.inputValue("#start"), "2027-01-04")
  assert.equal(await page.inputValue("#plan-notes"), notes)
  for (let day = 0; day < 7; day++) assert.equal(await page.inputValue(`[data-schedule="${day}"]`), schedule[day])
  await click("cancel")
  await click("ai")
  await page.waitForFunction(() => !document.querySelector("#ai-submit").disabled)
  assert.equal(await page.inputValue("#ai-notes"), notes)
  assert.equal(attempts, 2, "Regeneration waits for confirmation and retains the saved choices")
  await click("close")
  await click("list")
  assert.ok(await page.locator('[data-tick="pasta"]').isVisible())
  assert.ok(await page.locator('[data-tick="rice"]').isVisible())
  assert.equal(await page.locator('[data-tick="carrots"]').count(), 0, "Pantry ingredients do not become purchases")
  await click("delete")
  await click("confirm-delete")
  await page.waitForSelector("#amount")
  assert.deepEqual(errors, [])
  console.log("PASS full AI week: primary action, every selected preference, all seven statuses, five new dinners, missing-key and budget errors, shared shopping cost, reload and saved wishes.")
} finally {
  await browser.close()
}
