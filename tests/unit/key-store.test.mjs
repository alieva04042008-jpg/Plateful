import { test } from "node:test"
import assert from "node:assert/strict"
import { createKeyStore, keyStorageKey } from "../../src/services/key-store.js"

const memory = () => {
  const values = new Map()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
}

test("remembered keys survive a new page, opt-out stays temporary, and forgetting preserves the meal plan", () => {
  const storage = memory(), keys = createKeyStore({ storage })
  storage.setItem("plateful.browser.v1", JSON.stringify({ plan: { notes: "Keep my dinners" } }))
  const meal = storage.getItem("plateful.browser.v1")
  assert.equal(keys.get(), "")
  assert.equal(keys.shouldRemember(), true)
  assert.equal(keys.set("  test-remembered-key  "), true)
  assert.equal(storage.getItem(keyStorageKey), "test-remembered-key")
  const nextPage = createKeyStore({ storage })
  assert.equal(nextPage.get(), "test-remembered-key")
  assert.equal(nextPage.set("temporary-key", false), true)
  assert.equal(nextPage.shouldRemember(), false)
  assert.equal(nextPage.get(), "temporary-key")
  assert.equal(createKeyStore({ storage }).get(), "")
  keys.set("replacement-key")
  assert.equal(createKeyStore({ storage }).get(), "replacement-key")
  assert.equal(keys.clear(), true)
  assert.equal(keys.get(), "")
  assert.equal(createKeyStore({ storage }).get(), "")
  assert.equal(storage.getItem("plateful.browser.v1"), meal)
  nextPage.set("key-from-another-tab")
  assert.equal(keys.get(), "key-from-another-tab")
  keys.clear()
})

test("unavailable browser storage keeps a new key usable for the page without reviving an old key", () => {
  const storage = memory(), keys = createKeyStore({ storage })
  keys.set("old-remembered-key")
  storage.setItem = () => { throw Error("Storage full") }
  assert.equal(keys.set("new-page-key"), false)
  assert.equal(keys.get(), "new-page-key")
  assert.equal(storage.getItem(keyStorageKey), "old-remembered-key")
  const unavailable = createKeyStore({ storage: () => { throw Error("Storage denied") } })
  assert.equal(unavailable.get(), "")
  assert.equal(unavailable.set("page-key"), false)
  assert.equal(unavailable.get(), "page-key")
  assert.equal(unavailable.clear(), false)
  assert.equal(unavailable.get(), "")
})
