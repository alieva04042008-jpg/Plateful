import * as storage from "./services/storage.js"
import * as ai from "./services/ai.js"
import {
  days,
  products,
  recipes,
  configure,
  fresh,
  valid,
  shop,
  reconcile,
  safe,
  generate,
  toggle,
  delta,
  search,
  budgetMin,
  budgetMax,
  spendingRange,
} from "./domain/planner.js"
import * as ui from "./ui/views.js"
import { exportMenu, sendExport } from "./features/exports.js"

const $ = (id) => document.getElementById(id)
const app = $("app"),
  modal = $("modal"),
  mobile = matchMedia("(max-width: 800px)")
let plan,
  draft,
  step = 1,
  screen = "loading",
  editor,
  previous,
  message = "",
  ready = false
let revision = 0,
  planId = null,
  pending = false,
  writing = false,
  failed,
  active,
  checking = false,
  deleting = false
let aiState = null
const copy = structuredClone
const announce = (text) => ($("live").textContent = text)
function popup(title, body) {
  modal.innerHTML = `<div class="between"><h2 id="modalHeading">${ui.esc(title)}</h2><button class="circle" aria-label="Close" data-act="close">${ui.icon("close")}</button></div>${body}`
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
$("help").onclick = () => popup("How it works", ui.help)
modal.addEventListener("close", () => {
  aiState?.controller?.abort()
  aiState = null
})
modal.addEventListener("input", event => {
  if (event.target.id === "ai-key" && aiState?.needsKey && !aiState.controller)
    $("ai-submit").disabled = !event.target.value.trim()
})
modal.addEventListener("click", event => {
  if (!event.target.closest("#ai-forget") || aiState?.controller) return
  const removed = ai.forgetKey()
  $("ai-key").value = ""
  $("ai-remember").checked = true
  $("ai-forget").hidden = removed
  $("ai-submit").disabled = !!aiState?.needsKey
  if (removed) $("ai-status").textContent = "Saved key removed. Paste a key when you want to generate another week."
  $("ai-key-note").textContent = removed ? "Saved key removed from this browser." : "This browser couldn’t remove the saved key. Check its storage permissions and try again."
  $("ai-key").focus()
})
async function openAI(automatic = false) {
  if (saving()) return popup("Wait for your plan to save", "<p>Wait for Saved before generating a new menu.</p>")
  if (screen === "setup" && $("start") && (!$("start").checkValidity() || !$("start").value)) {
    $("setup-error").textContent = "Choose a Monday to start your week."
    return
  }
  const selected = screen === "setup" ? draft : plan
  const source = selected ? copy(selected) : null
  if (!source) return
  source.budget = Math.max(budgetMin, source.budget)
  const current = aiState = { source: copy(source), revision, planId, controller: null }
  popup("Generate your whole week with AI", ui.aiDialog(source, automatic))
  try {
    if (!source.schedule.some(status => ["cook", "quick"].includes(status))) {
      $("ai-status").textContent = "No cooking nights selected. Creating your week without a model request."
      $("ai-submit").disabled = false
      if (automatic) return generateAI()
      return
    }
    const connection = await ai.status()
    if (aiState !== current || !modal.open) return
    current.needsKey = !connection.configured
    $("ai-key-field").hidden = connection.configured
    $("ai-key").value = ai.getKey()
    $("ai-remember").checked = ai.shouldRememberKey()
    $("ai-forget").hidden = !ai.getKey()
    $("ai-status").textContent = connection.configured
      ? "AI will generate every cooking night together using the selections below and one weekly budget."
      : ai.getKey() ? "Your Gemini key is ready. Generate the whole week using your selections below."
        : "Paste your Gemini API key below. Remember on this device saves it for your next visit."
    $("ai-submit").disabled = !connection.configured && !ai.getKey()
    if (automatic && (connection.configured || ai.getKey())) return generateAI()
  } catch (error) {
    if (aiState === current) $("ai-status").textContent = error.message
  }
}
async function generateAI() {
  const current = aiState
  if (!current || current.controller) return
  if (current.needsKey) {
    const saved = ai.setKey($("ai-key").value, $("ai-remember").checked)
    $("ai-forget").hidden = !ai.getKey()
    if (!saved) $("ai-key-note").textContent = "This browser couldn’t update the saved key. You can still generate this week."
  }
  if (current.needsKey && !ai.getKey()) return $("ai-key").focus()
  current.controller = new AbortController()
  current.source.notes = $("ai-notes")?.value ?? current.source.notes ?? ""
  if ($("ai-notes")) $("ai-notes").disabled = true
  $("ai-key").disabled = true
  $("ai-remember").disabled = true
  $("ai-forget").disabled = true
  $("ai-submit").disabled = true
  $("ai-submit").textContent = "Planning your week…"
  $("ai-error").textContent = ""
  const target = spendingRange(current.source)
  $("ai-status").textContent = `AI is planning all your cooking nights to match €${(target.min / 100).toFixed(2)}–€${(target.max / 100).toFixed(2)} in groceries. Replanning if needed…`
  try {
    const result = await ai.generate(current.source, current.controller.signal)
    if (aiState !== current || !modal.open) return
    const week = await storage.addRecipes(result.dinners, current.source)
    const data = await storage.catalogue()
    if (aiState !== current || !modal.open) return
    if (revision !== current.revision || planId !== current.planId)
      throw Error("Your saved plan changed. Reload it before generating a new menu.")
    configure(data)
    const next = { ...current.source, week, removed: [] }
    const range = spendingRange(next)
    if (!valid(next) || shop(next).total !== result.total)
      throw Error("Ingredient prices or preferences changed. Try generating again.")
    if (result.total > range.max || result.total < range.min)
      throw Error(`The generated menu must cost €${(range.min / 100).toFixed(2)}–€${(range.max / 100).toFixed(2)}. Please generate a new week.`)
    aiState = null
    draft = null
    history.replaceState(null, "", "#week")
    change(next, current.source.schedule.some(status => ["cook", "quick"].includes(status))
      ? "Your whole week was generated with AI · grocery prices checked"
      : "Week updated · no cooking nights selected", false, false)
    window.scrollTo(0, 0)
  } catch (error) {
    if (aiState !== current || !modal.open) return
    $("ai-error").textContent = ["AbortError", "TimeoutError"].includes(error.name) ? "AI took too long. Try again." : error.message
    $("ai-status").textContent = "Your existing plan has not changed."
  } finally {
    if (aiState === current && modal.open) {
      current.controller = null
      $("ai-submit").disabled = false
      $("ai-submit").textContent = "Generate entire week"
      if ($("ai-notes")) $("ai-notes").disabled = false
      $("ai-key").disabled = false
      $("ai-remember").disabled = false
      $("ai-forget").disabled = false
    }
  }
}
function issue(text, retry = "retry") {
  $("issues").innerHTML =
    `<div class="notice bad between"><span>${ui.esc(text)}</span><button class="link" data-act="${retry}">${retry === "reload" ? "Load saved version" : "Retry"}</button></div>`
}
const saving = () => pending || writing || !!failed || deleting
function sync() {
  const label = failed
    ? "Unsaved"
    : writing || pending
      ? "Saving…"
      : deleting
        ? "Deleting…"
        : plan
          ? "Saved"
          : ""
  const del = app.querySelector('[data-act="delete"]')
  if (del) del.disabled = saving()
  $("sync").textContent = label
  $("sync").title = "Saved in this browser"
  $("sync").className = failed ? "bad" : ""
}
function persist() {
  pending = true
  sync()
  if (!failed) flush()
}
// Serialize writes. Keep the same request ID on a retry after an ambiguous response.
async function flush() {
  if (writing || deleting) return
  writing = true
  failed = null
  $("issues").replaceChildren()
  try {
    while (active || pending) {
      if (!active) {
        pending = false
        active = {
          snapshot: { ...copy(plan), id: planId, total: shop(plan).total },
          expected: revision,
          key: crypto.randomUUID(),
        }
      }
      const result = await storage.storeWeek(active.snapshot, active.expected, active.key)
      planId = result.id
      revision = result.revision
      plan.id = planId
      plan.revision = revision
      active = null
    }
  } catch (err) {
    failed = err
    if (/Stale plan|Prices changed|conflicts with preferences/.test(err.message))
      issue("The saved plan or catalogue changed. Loading it will discard unsaved changes.", "reload")
    else issue("Changes haven’t saved. Keep this tab open, check browser storage and retry.")
  } finally {
    writing = false
    sync()
  }
}
window.addEventListener("beforeunload", (e) => {
  if (saving()) {
    e.preventDefault()
    e.returnValue = true
  }
})
window.addEventListener("online", () => {
  if (failed) flush()
  else refresh()
})
function change(next, note, undo = false, list = screen === "list") {
  if (!valid(next))
    return issue("This dinner conflicts with your preferences. Reload your saved plan.", "reload")
  const old = plan
  previous = undo ? null : copy(old)
  plan = reconcile(next, undo ? null : old)
  const diff = shop(plan).total - (old ? shop(old).total : 0)
  message = note + (diff && old ? " · " + delta(diff) : "")
  editor = null
  screen = list ? "list" : "week"
  render()
  persist()
  announce(message)
}
function render(top = false) {
  const focused = document.activeElement
  const ref = focused?.id
  const attr = ["act", "mode", "tick", "schedule"].find((k) => focused?.dataset[k] != null)
  const d = focused?.dataset.d,
    key = focused?.dataset.key
  modal.close()
  document.body.classList.toggle("planner", screen === "list" || screen === "week")
  app.innerHTML =
    screen === "setup"
      ? ui.setup(draft, step, !!plan)
      : ui.view(plan, screen === "list", editor, mobile.matches, !!previous, message)
  if (top) {
    window.scrollTo(0, 0)
    app.querySelector("h1").tabIndex = -1
    app.querySelector("h1").focus({ preventScroll: true })
  } else if (ref && $(ref)) $(ref).focus({ preventScroll: true })
  else if (attr) {
    const el = [...app.querySelectorAll("[data-" + attr + "]")].find(
      (el) =>
        el.dataset[attr] === focused.dataset[attr] && el.dataset.d === d && el.dataset.key === key,
    )
    el?.focus({ preventScroll: true })
  }
}
function go(where, push = true) {
  if (!plan && where !== "setup") where = "setup"
  if (push && location.hash !== "#" + where) history.pushState(null, "", "#" + where)
  screen = where
  editor = null
  if (where === "setup" && !draft) {
    draft = copy(plan || fresh())
    draft.budget = Math.max(budgetMin, draft.budget)
    step = 1
  }
  render(true)
}
window.onpopstate = () => {
  if (ready)
    go(location.hash === "#list" ? "list" : location.hash === "#setup" ? "setup" : "week", false)
}
function start() {
  draft = copy(plan || fresh())
  draft.budget = Math.max(budgetMin, draft.budget)
  step = 1
  go("setup")
}
function setBudget(n) {
  draft.budget = Math.max(budgetMin, Math.min(budgetMax, Math.round(Number(n) || budgetMin / 100) * 100))
  $("amount").value = $("range").value = draft.budget / 100
  if ($("spending-target")) $("spending-target").textContent = ui.targetLabel(draft)
}
function build(regenerate = false) {
  const dates = $("start")
  if (!dates.checkValidity() || !dates.value) {
    $("setup-error").textContent = "Choose a Monday to start your week."
    return
  }
  const week = generate(draft, !!plan && !regenerate)
  if (!week) {
    $("setup-error").textContent =
      "No plan fits this budget. Try fewer dinners, review your pantry or raise the limit."
    return
  }
  const next = { ...copy(draft), week }
  const repeats = week.filter((v, i) => v !== null && week.indexOf(v) !== i).length
  const was = !!plan
  draft = null
  history.replaceState(null, "", "#week")
  change(
    next,
    repeats ? "Some meals repeat to fit your week." : was ? "Plan updated" : "",
    false,
    false,
  )
  window.scrollTo(0, 0)
}
async function removePlan() {
  if (saving()) return
  deleting = true
  sync()
  $("confirm-delete").disabled = true
  try {
    await storage.deleteWeek(planId, revision)
    plan = null
    previous = null
    message = ""
    draft = null
    revision = 0
    planId = null
    editor = null
    $("issues").replaceChildren()
    history.replaceState(null, "", "#setup")
    start()
    announce("Plan deleted.")
  } catch {
    $("delete-error").textContent = "Couldn’t delete this plan. Reconnect and try again."
    $("confirm-delete").disabled = false
  } finally {
    deleting = false
    sync()
  }
}
function adopt(saved) {
  if (saved && !valid(saved)) throw Error("Saved plan conflicts with the recipe catalogue")
  plan = saved ? reconcile(saved) : null
  previous = null
  editor = null
  draft = null
  planId = plan?.id || null
  revision = plan?.revision || 0
  sync()
}
async function init() {
  ready = false
  screen = "loading"
  $("sync").textContent = ""
  app.innerHTML = '<p class="loading" role="status">Loading your planner…</p>'
  $("issues").replaceChildren()
  try {
    await storage.connect()
    const [data, saved] = await Promise.all([storage.catalogue(), storage.loadWeek()])
    configure(data)
    adopt(saved)
    ready = true
    if (plan) go(location.hash === "#list" ? "list" : "week", false)
    else start()
  } catch (err) {
    app.innerHTML =
      `<section class="card saved"><h2>Couldn’t load your planner</h2><p>${ui.esc(err.message || "Check this website's browser storage permissions.")}</p><p>Your saved browser data has been left unchanged.</p><button class="primary" data-act="init">Try again</button></section>`
  }
}
// Observe other tabs without clobbering unsaved local edits or an open form.
async function refresh() {
  if (
    checking ||
    !ready ||
    saving() ||
    document.hidden ||
    modal.open ||
    $("manual-form") ||
    screen === "setup"
  )
    return
  checking = true
  const rev = revision,
    id = planId
  try {
    const latest = await storage.revision()
    if (latest?.id !== id || latest?.revision !== rev) {
      const [data, saved] = await Promise.all([storage.catalogue(), storage.loadWeek()])
      if (
        !saving() &&
        revision === rev &&
        planId === id &&
        !modal.open &&
        !$("manual-form") &&
        screen !== "setup"
      ) {
        configure(data)
        adopt(saved)
        message = "Saved plan refreshed"
        if (plan) render()
        else start()
      }
    }
    if (!failed) $("issues").replaceChildren()
  } catch {
    if (!saving()) issue("Can’t check for updates. Check your connection.", "refresh")
  } finally {
    checking = false
  }
}
setInterval(refresh, 20000)
window.addEventListener("focus", refresh)
window.addEventListener("storage", event => { if (event.key === storage.storageKey) refresh() })
document.addEventListener("visibilitychange", refresh)
function openSearch(d, mode) {
  const status = mode || (plan.schedule[d] === "quick" ? "quick" : "cook")
  editor = { q: "", filters: [], limit: "", show: false, ...editor, d, mode: status, repeat: null }
  render()
  focusPicker()
}
function focusPicker() {
  $("search").focus({ preventScroll: true })
  const panel = app.querySelector(".picker")
  if (mobile.matches) panel.closest(".day-wrap").scrollIntoView({ block: "start" })
  else if (panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: "start" })
}
function closeSearch() {
  const d = editor.d
  editor = null
  render()
  app.querySelector(`[data-act="swap"][data-d="${d}"]`)?.focus()
}
function results() {
  $("filter-count").textContent = ui.filterCount(editor)
  $("matches").innerHTML = ui.matches(plan, editor)
}
function selectMeal(id, confirmed = false) {
  const e = editor
  const hit = search(plan, e.d, e.mode, e.q, e.filters, e.limit).find((a) => a.r.id === id)
  if (!hit || hit.cost > plan.budget) return
  if (hit.planned.some((d) => d !== e.d) && !(confirmed && e.repeat === id)) {
    e.repeat = id
    results()
    app.querySelector('[data-act="repeat"]').focus()
    return
  }
  const next = copy(plan)
  next.week[e.d] = id
  next.schedule[e.d] = e.mode
  change(next, days[e.d] + " updated")
  app.querySelector(`[data-act="swap"][data-d="${e.d}"]`).focus({ preventScroll: true })
}
function setMode(d, s) {
  const n = copy(plan)
  if (s === "open" || s === "out") n.week[d] = null
  else if (!safe(n, recipes[n.week[d]], s)) return openSearch(d, s)
  n.schedule[d] = s
  change(n, days[d] + " updated")
}
function exchange(other) {
  const d = editor.d,
    n = copy(plan)
  for (const a of [n.schedule, n.week]) [a[d], a[other]] = [a[other], a[d]]
  change(n, days[d].slice(0, 3) + " ↔ " + days[other].slice(0, 3))
}
mobile.onchange = () => {
  if (ready && editor) render()
}
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && !modal.open && editor) {
    ev.preventDefault()
    closeSearch()
  }
})
function matchItem(value) {
  const normalized = value.trim().toLowerCase()
  return (
    Object.values(products).find((a) => a.name.toLowerCase() === normalized || a.id === normalized) ||
    plan.extras.find((a) => a.name.toLowerCase() === normalized)
  )
}
function addItem(form) {
  const fields = form.elements,
    name = fields.namedItem("name").value.trim()
  const known = matchItem(name)
  const n = copy(plan),
    key = known?.id || known?.k || "x-" + crypto.randomUUID()
  const q = Number(fields.qty.value) * (known?.pack_size || 1)
  const price = known?.price_cents ?? known?.price ?? Math.round(Number(fields.price.value) * 100)
  const existing = n.extras.find((x) => x.k === key)
  const error = (text) => ($("manual-note").textContent = text)
  if (!name) return error("Enter an item name.")
  if (known?.allergen && n.avoid.includes(known.allergen))
    return error("This ingredient is on your allergy list.")
  if (q + (existing?.q || 0) > (products[key] ? 100000 : 999) || (!existing && n.extras.length >= 100))
    return error("That exceeds the list limit. Reduce the amount or remove an item.")
  if (existing) existing.q += q
  else n.extras.push({ k: key, name: known?.name || name, q, price })
  toggle(n.removed, key, false)
  toggle(n.home, key, false)
  change(n, "Item added")
}
app.addEventListener("submit", (ev) => {
  ev.preventDefault()
  if (ev.target.id === "manual-form") addItem(ev.target)
})
app.addEventListener("input", ({ target: t }) => {
  if (t.id === "range") setBudget(t.value)
  if (t.id === "plan-notes") draft.notes = t.value
  if (t.id === "search" || t.id === "limit") {
    editor[t.id === "search" ? "q" : "limit"] = t.value
    editor.repeat = null
    results()
  }
  if (t.name === "name") {
    const a = matchItem(t.value),
      price = t.form.elements.price
    $("qty-label").textContent = a?.pack_size ? "Packs (" + a.pack_size + " " + a.unit + ")" : "Items"
    price.readOnly = !!a
    price.value = a ? ((a.price_cents ?? a.price) / 100).toFixed(2) : "0.00"
    $("manual-note").textContent = a
      ? "This amount will be combined with any existing quantity."
      : "Set a price to include it in your estimate."
  }
})
app.addEventListener(
  "toggle",
  ({ target: t }) => {
    if (t.id === "filter-box" && editor && t.isConnected) editor.show = t.open
  },
  true,
)
app.addEventListener("change", ({ target: t }) => {
  const { mode, schedule, filter, tick } = t.dataset
  if (t.id === "amount") setBudget(t.value)
  if (t.id === "diet") draft.diet = Number(t.value)
  if (t.id === "start" && t.value && t.validity.valid) draft.start = t.value
  if (schedule != null) draft.schedule[+schedule] = t.value
  if (mode != null) setMode(+mode, t.value)
  if (filter) {
    toggle(editor.filters, filter, t.checked)
    editor.repeat = null
    results()
  }
  if (tick) {
    const next = copy(plan)
    toggle(next.checked, tick, t.checked)
    change(next, t.checked ? "Item checked" : "Item unchecked")
  }
  if (t.id === "target-day") openSearch(+t.value)
  if (t.id === "exchange" && t.value !== "") exchange(Number(t.value))
})
document.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-act]")
  if (!btn || btn.disabled || deleting) return
  const { act, key, id } = btn.dataset,
    d = Number(btn.dataset.d)
  switch (act) {
    case "ai":
      return openAI()
    case "ai-generate":
      return generateAI()
    case "init":
      return init()
    case "reload":
      failed = null
      active = null
      pending = false
      message = ""
      return init()
    case "retry":
      return flush()
    case "refresh":
      return refresh()
    case "close":
      return modal.close()
    case "minus":
      return setBudget(draft.budget / 100 - 1)
    case "plus":
      return setBudget(draft.budget / 100 + 1)
    case "next":
      if (step === 3) return openAI(true)
      step++
      return render(true)
    case "regenerate":
      return build(true)
    case "catalogue":
      return build()
    case "back":
      step--
      return render(true)
    case "edit":
      return start()
    case "cancel":
      draft = null
      return go("week")
    case "pick":
      return popup(key === "home" ? "What’s at home?" : "Any allergies?", ui.pick(key, draft))
    case "apply":
      draft[key] = Array.from(modal.querySelectorAll("input:checked"), (x) => x.value)
      render()
      return app.querySelector('[data-key="' + key + '"]').focus()
    case "list":
    case "week":
      return go(act)
    case "recipe":
      return popup(recipes[plan.week[d]].name, ui.instructions(recipes[plan.week[d]], d))
    case "skip":
      return setMode(d, "open")
    case "swap":
      return editor?.d === d && !modal.open ? closeSearch() : openSearch(d)
    case "search":
      return editor ? focusPicker() : openSearch(0)
    case "close-search":
      return closeSearch()
    case "kind":
      editor.mode = key
      editor.repeat = null
      return render()
    case "choose":
    case "repeat":
      return selectMeal(Number(id), act === "repeat")
    case "dismiss-repeat":
      editor.repeat = null
      return results()
    case "clear":
      Object.assign(editor, { q: "", filters: [], limit: "", repeat: null })
      render()
      return focusPicker()
    case "undo":
      if (previous) change(previous, "Change undone", true)
      return
    case "add-item":
      $("manual").innerHTML = ui.manual(plan)
      return $("manual-form").elements.namedItem("name").focus()
    case "cancel-item":
      return $("manual").replaceChildren()
    case "remove":
    case "restore":
    case "home":
    case "buy": {
      const n = copy(plan)
      if (act === "remove" && n.extras.some((x) => x.k === key))
        n.extras = n.extras.filter((x) => x.k !== key)
      else if (act === "remove" || act === "restore") toggle(n.removed, key, act === "remove")
      else toggle(n.home, key, act === "home")
      change(n, act === "remove" ? "Item removed" : act === "home" ? "Marked at home" : "List updated")
      return
    }
    case "delete":
      if (saving()) {
        announce("Wait for changes to save first.")
        return
      }
      return popup(
        "Delete this plan?",
        '<p>The week, preferences and shopping list will be permanently deleted.</p><p class="bad" role="alert" id="delete-error"></p><div class="actions"><button class="outline" data-act="close">Cancel</button><button id="confirm-delete" class="primary" data-act="confirm-delete">Delete plan</button></div>',
      )
    case "confirm-delete":
      return removePlan()
    case "export":
      return popup("Export & Share", exportMenu(screen === "list"))
    case "send":
      return sendExport(key, plan, screen === "list")
  }
})
init()
