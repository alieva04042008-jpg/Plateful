import {
  days,
  diets,
  modes,
  recipes,
  products,
  allergens,
  weekly,
  unit,
  money,
  dateAt,
  shop,
  search,
  delta,
  budgetMin,
  budgetMax,
  spendingRange,
} from "../domain/planner.js"
export const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  )
const paths = {
  ai: "m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3M20 2v4m-2-2h4",
  swap: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4",
  export: "M12 16V3m-5 5 5-5 5 5M4 13v6q0 2 2 2h12q2 0 2-2v-6",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 6v6l4 2",
  bag: "M5 8h14l2 13H3L5 8Zm4 1V6a3 3 0 0 1 6 0v3",
  close: "M6 6l12 12M6 18 18 6",
  undo: "M9 5 3 11l6 6M4 11h11a6 6 0 0 1 6 6v2",
  settings:
    "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  home: "m3 11 9-8 9 8M5 9v12h14V9M10 21v-7h4v7",
  out: "M5 3v6a3 3 0 0 0 6 0V3M8 3v18m10 0V3q-4 2-4 10h4",
  plus: "M12 4v16M4 12h16",
  arrow: "M3 12h17M14 6l6 6-6 6",
  calendar: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16",
  down: "m6 9 6 6 6-6",
}
export const icon = (k) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`
const opt = (k, v, s) => `<option value="${esc(k)}" ${s === k ? "selected" : ""}>${esc(v)}</option>`
const statusSelect = (s, d, edit = false) =>
  `<select aria-label="${days[d]} dinner plan" data-${edit ? "mode" : "schedule"}="${d}">${Object.entries(
    modes,
  )
    .map(([k, v]) => opt(k, v, s))
    .join("")}</select>`
const dayName = (d) => days[d].slice(0, 3)
export function targetLabel(plan) {
  const { min, max } = spendingRange(plan)
  return `${money(min)}–${money(max)}`
}
export function setup(p, i, editing) {
  const content = [
    `<h1>What's your weekly grocery budget?</h1><p class="lead">Choose what you want to spend on one person’s dinners. AI plans groceries between €3 below your selection and the selected amount.</p>
 <div class="controls"><button class="circle" aria-label="Decrease budget" data-act="minus">−</button><label class="amount">€<input type="number" id="amount" aria-label="Weekly budget in euros" min="${budgetMin / 100}" max="${budgetMax / 100}" value="${p.budget / 100}"><span>/week</span></label><button class="circle" aria-label="Increase budget" data-act="plus">+</button></div>
 <input id="range" type="range" min="${budgetMin / 100}" max="${budgetMax / 100}" value="${p.budget / 100}" aria-label="Weekly budget"><div class="between ends"><span>${money(budgetMin)}</span><span>${money(budgetMax)}</span></div>
 <div class="summary"><span>1 person</span><i></i><span>7 days</span><i></i><span>1 shopping list</span></div>
 <p class="fine">Target groceries: <b id="spending-target">${targetLabel(p)}</b>. Prices are estimates; restaurant costs are excluded.</p>`,
    `<h1>Make it yours.</h1><p class="lead">Tell us what you eat and what’s in the kitchen.</p>
 <label><b>Diet</b><select id="diet">${diets.map((a, j) => opt(j, a, p.diet)).join("")}</select></label>
 ${["avoid", "home"].map((k, j) => `<button class="choice" data-act="pick" data-key="${k}"><span>${j ? "Already at home" : "Allergies"}<small>${p[k].map((a) => esc(j ? products[a].name : a)).join(", ") || "None"}</small></span>Edit ${icon("plus")}</button>`).join("")}`,
    `<h1>Plan your evenings.</h1><p class="lead">Quick meals take 20 minutes or less. Leave as many nights open as you like.</p>
 <label class="between week-start">Week of<input type="date" aria-label="Week of Monday" id="start" min="2000-01-03" max="2099-12-28" step="7" value="${p.start}"></label>
 ${days.map((day, d) => `<label class="day between"><span>${day}</span>${statusSelect(p.schedule[d], d)}</label>`).join("")}
 <label class="plan-wishes" for="plan-notes"><b>Anything else for your week?</b></label>
 <textarea id="plan-notes" maxlength="500" rows="2" placeholder="For example: Mediterranean dinners, more vegetables, something different each day.">${esc(p.notes || "")}</textarea>`,
  ]
  return `<section class="setup ${i > 1 ? "later" : ""}"><div class="hero"><strong>Plan the week.<br>Shop once.</strong></div><div class="form"><div class="steps">${[1, 2, 3].map((n) => `<span class="${n <= i ? "on" : ""}"></span>`).join("")}<b>Step ${i} of 3</b></div>${content[i - 1]}
 <div id="setup-error" role="alert"></div>
 <div class="actions">${i > 1 ? '<button class="link" data-act="back">← Back</button>' : ""}<button class="primary" data-act="next">${i === 3 ? (editing ? "Update my week with AI" : "Generate my week with AI") : "Continue →"}</button></div>
 ${i === 3 ? `<p class="fine">AI plans all your cooking nights to match ${targetLabel(p)} in groceries, with prices checked before saving.</p><details class="catalogue-option"><summary>Plan without AI</summary><p class="small">Catalogue plans may cost less than the spending target.</p><button class="outline" data-act="catalogue">${editing ? "Apply choices to catalogue meals" : "Generate from saved recipes"}</button>${editing ? '<button class="outline regenerate" data-act="regenerate">Generate fresh catalogue plan</button>' : ""}</details>` : ""}
 ${editing ? '<button class="link" data-act="cancel">Cancel changes</button>' : ""}</div></section>`
}
export function pick(k, p) {
  const home = k === "home",
    keys = home ? Object.keys(products) : allergens
  return `<p>${home ? "Tick ingredients you have enough of for the entire week." : "Exclude recipes with these listed ingredients. Check labels for traces and other allergens."}</p>
 <div class="scroller">${keys.map((a) => `<label class="tick item"><input type="checkbox" value="${esc(a)}" ${p[k].includes(a) ? "checked" : ""}>${esc(home ? products[a].name : a)}</label>`).join("")}</div>
 <div class="actions"><button class="primary" data-act="apply" data-key="${k}">Save ${home ? "ingredients" : "allergies"}</button></div>`
}
export function instructions(r, d) {
  return `<p>${days[d]} · ${r.minutes} min · 1 serving</p><h3>Ingredients</h3><ul>${Object.entries(
    r.ingredients,
  )
    .map(([k, q]) => `<li>${esc(products[k].name)} · ${unit(q, products[k].unit)}</li>`)
    .join(
      "",
    )}</ul><h3>How to cook</h3><ol>${r.instructions.map((s) => `<li>${esc(s)}</li>`).join("")}</ol><p>Check labels for allergens and traces.</p><div class="actions"><button class="outline" data-act="skip" data-d="${d}">Skip dinner</button><button class="primary" data-act="swap" data-d="${d}">Swap meal</button></div>`
}
const filterNames = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  20: "Under 20 minutes",
  30: "Under 30 minutes",
  budget: "Within remaining budget",
  new: "Not already planned",
  home: "Uses ingredients at home",
}
export function matches(p, e) {
  const results = search(p, e.d, e.mode, e.q, e.filters, e.limit)
  return `<div class="between match-head"><span role="status">${results.length} matching recipe${results.length === 1 ? "" : "s"}</span><button class="link" data-act="clear">Clear filters</button></div>
 <div class="choices">${
   results
     .map(({ r, cost, change, planned }) => {
       const here = p.week[e.d] === r.id && e.mode === p.schedule[e.d],
         over = cost > p.budget
       const other = planned.filter((i) => i !== e.d),
         confirm = e.repeat === r.id
       return `<div class="candidate">
     <button class="result" data-act="choose" data-id="${r.id}" ${here || over ? "disabled" : ""}>
     <span><b>${esc(r.name)}</b><small>${r.minutes} min${r.diet ? " · " + diets[r.diet] : ""}</small>
     ${planned.length ? `<small class="planned">Planned · ${planned.map(dayName).join(", ")}</small>` : ""}</span>
     <span class="impact ${over ? "bad" : change <= 0 ? "good" : ""}">${delta(change)}<small>${over ? "Over budget" : here ? "Current" : other.length ? "Repeat…" : money(cost) + " total"}</small></span></button>
     ${confirm ? `<div class="repeat"><p>Already on ${other.map((i) => days[i]).join(", ")}. Repeat on ${days[e.d]}?</p><div class="between"><button class="link" data-act="dismiss-repeat">Cancel</button><button class="swap" data-act="repeat" data-id="${r.id}">Repeat meal</button></div></div>` : ""}</div>`
     })
     .join("") || '<p class="empty">No matching recipes. Try adjusting your filters.</p>'
 }</div>`
}
function picker(p, e) {
  const { d, mode } = e
  return `<section class="picker card" aria-label="Choose a recipe">
 <div class="between"><label class="target"><span class="sr">Choose day to change</span><select id="target-day">${days.map((day, j) => opt(j, day, d)).join("")}</select>${icon("down")}</label><button class="circle" aria-label="Close recipe search" data-act="close-search">${icon("close")}</button></div>
 <div class="kinds">${["cook", "quick"].map((s) => `<button data-act="kind" data-key="${s}" aria-pressed="${mode === s}">${s === "cook" ? "Cook at home" : "Quick · ≤20 min"}</button>`).join("")}</div>
 <label class="find">${icon("search")}<input type="search" autocomplete="off" id="search" placeholder="Recipe, ingredient, diet or time" aria-label="Search recipes" value="${esc(e.q)}"></label>
 <details id="filter-box" ${e.show ? "open" : ""}><summary>${icon("settings")} Filters <span id="filter-count">${filterCount(e)}</span></summary>
 <div class="checks">${Object.entries(filterNames)
   .map(
     ([k, v]) =>
       `<label><input type="checkbox" data-filter="${k}" ${e.filters.includes(k) ? "checked" : ""}>${v}</label>`,
   )
   .join("")}</div>
 <label class="between limit">Max. added cost (€)<input type="number" id="limit" placeholder="Any" step=".01" value="${esc(e.limit)}"></label>
 <p class="small">Pantry matches use ingredients beyond oil and salt. Try “vegan”, “15 min” or “+€0.99”.</p></details>
 <div id="matches">${matches(p, e)}</div>
 <label class="exchange">Exchange dinner with<select id="exchange"><option value="">Choose a day…</option>${days.map((day, j) => (j === d ? "" : opt(j, day + " · " + (recipes[p.week[j]]?.name || modes[p.schedule[j]]), -1))).join("")}</select></label></section>`
}
export function filterCount(e) {
  const n = e.filters.length + Number(e.limit !== "")
  return n ? "(" + n + ")" : ""
}
function meal(p, d, e, compact) {
  const id = p.week[d],
    r = recipes[id],
    s = p.schedule[d],
    chosen = e?.d === d
  return `<div class="day-wrap day-${s} ${chosen ? "selected" : ""}"><div class="meal">
 <span class="weekday">${dayName(d)}</span>
 ${r ? `<button class="open" data-act="recipe" data-d="${d}">${esc(r.name)}<small>${icon("clock")} ${r.minutes} min · View recipe</small></button>` : `<div class="open no-meal">${s === "out" ? icon("out") + " Eating out" : "Unplanned"}<small>${s === "out" ? "Restaurant costs excluded" : "No dinner selected"}</small></div>`}
 <label class="mode">${statusSelect(s, d, true)}${icon("down")}</label>
 <button class="swap" data-act="swap" data-d="${d}" aria-expanded="${chosen}" aria-label="${r ? "Swap" : "Add"} ${days[d]}">${r ? icon("swap") + " Swap" : icon("plus") + " Add"}</button>
 </div>${compact && chosen ? picker(p, e) : ""}</div>`
}
function summary(p, total, editing) {
  const left = p.budget - total
  const target = spendingRange(p), below = total < target.min
  return `<aside class="card budget ${editing ? "condensed" : ""}">
 <div class="mini"></div><div class="figures">
 <div class="between allowance"><span>Weekly budget</span><b>${weekly(p.budget)}</b></div>
 <div class="estimate"><p>Estimated groceries</p><div class="total">${money(total)}</div></div>
 <div class="between target-cost"><span>Target groceries</span><b>${targetLabel(p)}</b></div>
 <div class="bar"><div style="width:${Math.min(100, (total * 100) / p.budget)}%"></div></div>
 <div class="between good ${left < 0 || below ? "bad" : ""}"><span>${left < 0 ? "Over budget" : below ? "Below target" : "Remaining budget"}</span><b>${money(below ? target.min - total : Math.abs(left))}</b></div>
 </div><small>Estimated Barcelona prices, rounded to whole packs. Restaurant costs excluded. Your plan saves in this browser.</small>
 <div class="prefs">${diets[p.diet]}${p.avoid.length ? " · Avoiding " + p.avoid.map(esc).join(", ") : ""}<button class="link" data-act="edit">Edit plan</button></div>
 <button class="outline ai-trigger" data-act="ai">${icon("ai")} Regenerate AI week</button>
 </aside>`
}

export function aiDialog(p, automatic = false) {
  const selected = [
    ["Week of", p.start], ["Weekly budget", weekly(p.budget)], ["Target groceries", targetLabel(p)], ["Diet", diets[p.diet]],
    ["Allergies", p.avoid.join(", ") || "None"],
    ["Already at home", p.home.map(id => products[id]?.name || id).join(", ") || "None"],
    ...(automatic && p.notes ? [["Food wishes", p.notes]] : []),
  ]
  return `<p>AI plans your whole week to match ${targetLabel(p)} in actual grocery packs. It uses all your selections and revises the menu if the calculated cost misses that range.</p>
 <dl class="ai-selections">${selected.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>
 <ul class="ai-schedule">${days.map((day, index) => `<li><b>${day}</b><span>${modes[p.schedule[index]]}${p.schedule[index] === "quick" ? " · ≤20 min" : ""}</span></li>`).join("")}</ul>
 ${automatic ? "" : `<label for="ai-notes"><b>Anything else for the whole week?</b></label><textarea id="ai-notes" maxlength="500" rows="3" placeholder="Your food wishes">${esc(p.notes || "")}</textarea>`}
 <div id="ai-key-field" hidden><label for="ai-key"><b>Gemini API key</b></label><input id="ai-key" type="password" autocomplete="off" spellcheck="false" placeholder="Paste your Gemini API key"><div class="between"><label class="tick small"><input id="ai-remember" type="checkbox" checked>Remember on this device</label><button class="link" id="ai-forget" type="button" hidden>Forget key</button></div><p class="small" id="ai-key-note">The key is remembered in this browser when you generate. Use Forget key to remove it, or untick Remember to use it only for this page.</p><p class="small">Get a key in <a href="https://aistudio.google.com/api-keys" target="_blank" rel="noopener noreferrer">Google AI Studio</a>. It is sent securely to Gemini through this website.</p></div>
 <p class="small">Your food preferences, budget and ingredient prices are sent to Gemini. Prices are catalogue estimates, rounded to whole packs.</p>
 <p id="ai-status" role="status">Checking the AI connection…</p>
 <p id="ai-error" class="bad" role="alert"></p>
 <div class="actions"><button class="outline" data-act="close">Cancel</button><button class="primary" id="ai-submit" data-act="ai-generate" disabled>Generate entire week</button></div>`
}
export function view(p, list, e, compact, undo, msg) {
  const { total, items, pantry, removed } = shop(p),
    count = p.week.filter((i) => i !== null).length
  const short = (d) =>
    new Date(dateAt(p.start, d) + "T12:00Z").toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })
  return `<div class="top"><div><div class="eyebrow">${short(0)} – ${short(6)} · ${count} dinner${count !== 1 ? "s" : ""} · 1 person</div><h1>${list ? "Shopping list" : "Your week"}</h1></div>
 <button class="outline export" data-act="export">${icon("export")} Export &amp; Share</button></div>
 <div class="results ${e && !compact ? "editing" : ""}">
 <div class="left">${summary(p, total, !!e && !compact)}${e && !compact ? picker(p, e) : ""}</div>
 <div class="right">
 <section class="card meals">${list ? shopping(p, items, pantry, removed) : `<div class="between meal-head"><h3>Dinner plan</h3><button class="link" data-act="search">${icon("search")} Search recipes</button></div>${days.map((_, d) => meal(p, d, e, compact)).join("")}`}</section>
 <div class="footer"><div class="response">${msg ? `<span>${esc(msg)}</span>` : ""}${undo ? `<button class="link" data-act="undo">${icon("undo")} Undo</button>` : ""}</div>
 <button data-act="${list ? "week" : "list"}" class="primary">${list ? "← Back to meal plan" : "View shopping list " + icon("arrow")}</button></div></div>
 </div><div class="minor"><button class="link" data-act="delete">Delete plan</button></div>`
}

export function groups(items) {
  const g = new Map()
  for (const a of items) {
    if (!g.has(a.category)) g.set(a.category, [])
    g.get(a.category).push(a)
  }
  return [...g]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => [k, v.sort((a, b) => a.name.localeCompare(b.name))])
}
function shopping(p, items, pantry, removed) {
  function row(a) {
    const name = esc(a.name)
    return `<div class="item between">
   <label class="tick"><input type="checkbox" data-tick="${a.k}" ${p.checked.includes(a.k) ? "checked" : ""}><span><b>${name}</b>
   <small>${a.count} × ${a.u === "items" ? "1 item" : unit(a.size, a.u)} · Need ${unit(a.q, a.u)}</small>
   ${a.extra ? `<small>Includes ${unit(a.extra, a.u)} added manually</small>` : ""}</span></label>
   <strong>${money(a.cost)}</strong>
   <div class="row item-actions">${products[a.k] ? `<button class="tool" title="Already at home" aria-label="Move ${name} home" data-act="home" data-key="${a.k}">${icon("home")}</button>` : ""}
   <button class="tool" title="${a.extra ? "Remove manual quantity" : "Remove from list"}" aria-label="Remove ${name}" data-act="remove" data-key="${a.k}">${icon("close")}</button></div></div>`
  }
  return `<div class="between meal-head"><div><h3>To buy</h3><span class="small" id="done">${p.checked.length} of ${items.length} checked</span></div><button class="swap" data-act="add-item">${icon("plus")} Add item</button></div>
 <div id="manual"></div>
 ${
   groups(items)
     .map(([name, group]) => `<h4 class="eyebrow">${esc(name)}</h4>${group.map(row).join("")}`)
     .join("") || '<p class="empty">Nothing to buy. Add an item or plan a dinner.</p>'
 }
 <div class="other"><h3>Already at home</h3>${pantry.map((a) => `<div class="between item"><span>${esc(a.name)} · ${unit(a.q, a.u)}</span><button class="link" data-act="buy" data-key="${a.k}">Move to list</button></div>`).join("") || '<p class="small">No required ingredients marked at home.</p>'}</div>
 ${removed.length ? `<div class="other"><h3>Removed from list</h3><p class="small">Still needed for dinner. Excluded from the estimate.</p>${removed.map((a) => `<div class="between item"><span>${esc(a.name)} · ${unit(a.q, a.u)}</span><button class="link" data-act="restore" data-key="${a.k}">Restore</button></div>`).join("")}</div>` : ""}`
}
export function manual(p) {
  return `<form id="manual-form"><label>Item name<input name="name" required maxlength="60" list="products" placeholder="e.g. Apples" autocomplete="off"></label>
 <datalist id="products">${[...Object.values(products), ...p.extras.filter((x) => !products[x.k])].map((a) => `<option value="${esc(a.name)}"></option>`).join("")}</datalist>
 <div class="row"><label><span id="qty-label">Items</span><input name="qty" type="number" value="1" required min="1" max="99"></label><label>Price each (€)<input name="price" type="number" value="0.00" required step=".01" min="0" max="999.99"></label></div>
 <p id="manual-note" class="small">Set a price to include it in your estimate.</p><div class="actions"><button type="button" class="link" data-act="cancel-item">Cancel</button><button type="submit" class="primary">Add to list</button></div></form>`
}
export const help = `<ol><li>Set a seven-day grocery budget for one person, then choose your diet, allergies and pantry.</li><li>Plan any number of dinners. Quick meals take up to 20 minutes.</li><li>Select a recipe for instructions. Use Swap to search, intentionally repeat a dish or exchange two days, including their dinner types.</li><li>Check purchases as you go. The house icon marks a full supply at home. Removing an ingredient leaves a reminder.</li></ol><p>We combine quantities before pricing whole packs. Estimates use sample Barcelona prices and exclude eating out. Check labels for allergens and traces.</p><p>Changes save automatically in this browser. Clearing site data deletes the saved plan. Export it to keep a copy.</p><button class="primary" data-act="close">Got it</button>`
