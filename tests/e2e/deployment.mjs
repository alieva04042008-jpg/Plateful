import { chromium } from "playwright-core"
import assert from "node:assert/strict"

const url = process.env.TEST_URL || "http://127.0.0.1:3000"
const cfg = await (await fetch(url + "/config.json")).json()
assert.equal(cfg.url, null, "Use the local app for deployment failure checks.")
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium" })
const page = await browser.newPage()
const errors = []
page.on("pageerror", error => errors.push(error.message))
try {
  await page.route("**/app.js", route => route.abort())
  await page.goto(url)
  await page.getByRole("heading", { name: "Couldn’t start your planner" }).waitFor()
  assert.ok(!(await page.locator("#app").innerText()).includes("Loading your planner"))
  await page.unroute("**/app.js")
  await page.getByRole("button", { name: "Reload", exact: true }).click()
  await page.waitForSelector("#amount")
  console.log("PASS missing JavaScript shows an error and recovers after reload")

  await page.route("**/config.json", route => route.fulfill({ status: 503, json: { error: "Add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in Vercel, then redeploy." } }))
  await page.reload()
  await page.getByRole("heading", { name: "Couldn’t load your planner" }).waitFor()
  assert.match(await page.locator("#app").innerText(), /Add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY/)
  await page.unroute("**/config.json")
  await page.getByRole("button", { name: "Try again", exact: true }).click()
  await page.waitForSelector("#amount")
  console.log("PASS missing hosted environment settings are visible and retry recovers")

  await page.route("**/config.json", route => route.fulfill({ status: 404, contentType: "text/plain", body: "NOT_FOUND" }))
  await page.reload()
  await page.getByRole("heading", { name: "Couldn’t load your planner" }).waitFor()
  assert.match(await page.locator("#app").innerText(), /configuration API is missing/)
  assert.deepEqual(errors, [])
  console.log("PASS missing configuration API shows deployment guidance without an endless spinner")
} finally {
  await browser.close()
}
