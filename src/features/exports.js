import { days, recipes, shop, weekly, money, unit, dateAt, modes } from "../domain/planner.js"
import { groups } from "../ui/views.js"
const disclaimer = "Whole-pack estimates for Barcelona. Restaurant costs excluded."
export function exportMenu(list) {
  return `<p>${list ? "Shopping list" : "Weekly dinner plan"} · Current version</p>
 ${[["pdf", "Download PDF"], ["csv", "Download CSV"], ["ics", "Add to calendar (.ics)"], ["copy", "Copy as formatted text"], ...(navigator.share ? [["share", "Share on device"]] : [])].map(([key, title]) => `<button class="choice" data-act="send" data-key="${key}">${title}<span aria-hidden="true">→</span></button>`).join("")}
 <div id="export-status" role="status"></div>`
}
const encoder = new TextEncoder()
function fold(line) {
  let bytes = 0,
    out = ""
  for (const ch of line) {
    const n = encoder.encode(ch).length
    if (bytes + n > 75) {
      out += "\r\n "
      bytes = 1
    }
    bytes += n
    out += ch
  }
  return out
}
function calendar(events, stamp) {
  const escape = (s) =>
    s.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll(",", "\\,").replaceAll(";", "\\;")
  const date = (s) => s.replaceAll("-", "")
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Plateful//Dinner planner//EN",
    "CALSCALE:GREGORIAN",
  ]
  for (const e of events)
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + e.key + "-" + date(e.date) + "@plateful.local",
      "DTSTAMP:" + stamp,
      "DTSTART;VALUE=DATE:" + date(e.date),
      "DTEND;VALUE=DATE:" + date(dateAt(e.date, 1)),
      "TRANSP:TRANSPARENT",
      "SUMMARY:" + escape(e.title),
      "DESCRIPTION:" + escape(e.desc),
      "END:VEVENT",
    )
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n"
}
function csvCell(value) {
  const s = String(value)
  // Keep numeric values numeric. Treat spreadsheet formulas in user-entered names as text.
  return (
    '"' +
    (typeof value === "string" && /^[\s]*[=+@-]/.test(s) ? "'" : "") +
    s.replaceAll('"', '""') +
    '"'
  )
}
export function report(p, list = false) {
  const { total, items, pantry, removed } = shop(p)
  const name = list ? "Shopping list" : "Dinner plan"
  const title = `Plateful · ${name}`,
    last = dateAt(p.start, 6)
  const range = p.start + " to " + last
  const summary = `Budget ${weekly(p.budget)}   ·   Estimated groceries ${money(total)}   ·   Remaining ${money(p.budget - total)}`
  const lines = [],
    rows = [],
    events = []
  const add = (left, right = "", heading = false) => lines.push({ left, right, heading })
  const headers = list
    ? [
        "Section",
        "Category",
        "Item",
        "Required",
        "Unit",
        "Packs to buy",
        "Pack size",
        "Unit price EUR",
        "Cost EUR",
        "Checked",
      ]
    : ["Date", "Day", "Status", "Recipe", "Minutes"]
  const otherHeaders = ["Week start", "Budget EUR", "Groceries EUR", "Remaining EUR", "Pricing"]
  const euros = (c) => (c / 100).toFixed(2)
  if (!list) {
    days.forEach((day, i) => {
      const date = dateAt(p.start, i),
        r = recipes[p.week[i]],
        s = p.schedule[i],
        status = s === "open" ? "Unplanned" : modes[s]
      const detail = r ? `${r.name} · ${r.minutes} min` : status
      add(day + " · " + date, r ? status : "", true)
      add(detail)
      rows.push([date, day, status, r?.name || "", r?.minutes ?? ""])
      events.push({
        date,
        key: "dinner",
        title: "Dinner · " + (r?.name || status),
        desc: [
          r ? status + " · " + r.minutes + " min" : "No groceries for this day.",
          summary,
          disclaimer,
        ].join("\n"),
      })
    })
  } else {
    for (const [section, group] of [
      ["To buy", items],
      ["At home", pantry],
      ["Removed", removed],
    ]) {
      const buy = section === "To buy"
      add(section, "", true)
      if (!group.length) add("None")
      for (const [category, groupRows] of groups(group)) {
        if (buy) add(category, "", true)
        for (const a of groupRows) {
          const done = p.checked.includes(a.k)
          const label = (buy ? (done ? "[x] " : "[ ] ") : "") + a.name + " · " + unit(a.q, a.u)
          add(label, buy ? a.count + " × " + unit(a.size, a.u) + " · " + money(a.cost) : category)
          rows.push([
            section,
            category,
            a.name,
            a.q,
            a.u,
            buy ? a.count : 0,
            a.size,
            euros(a.price),
            euros(buy ? a.cost : 0),
            buy ? (done ? "yes" : "no") : "",
          ])
        }
      }
    }
    if (!rows.length) rows.push(["Nothing to buy", ...Array(headers.length - 1).fill("")])
  }
  const body = lines
    .map((a) => (a.heading ? "\n" : "") + a.left + (a.right ? " — " + a.right : ""))
    .join("\n")
  const text = [title, range, summary, body, "\n" + disclaimer].join("\n")
  if (list)
    events.push({ date: p.start, key: "shopping", title: name + " · " + money(total), desc: text })
  const csv =
    "\uFEFF" +
    [
      [...headers, ...otherHeaders],
      ...rows.map((row) => [
        ...row,
        p.start,
        euros(p.budget),
        euros(total),
        euros(p.budget - total),
        disclaimer,
      ]),
    ]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n") +
    "\r\n"
  const stamp = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z"
  return {
    title,
    name,
    range,
    lines,
    text,
    csv,
    ics: calendar(events, stamp),
    summary,
    filename: "Plateful-" + (list ? "shopping" : "dinners") + "-" + p.start,
  }
}
async function pdf(data) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib")
  const doc = await PDFDocument.create()
  doc.setTitle(data.title)
  const regular = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold),
    serif = await doc.embedFont(StandardFonts.TimesRomanBold)
  const ink = rgb(0.3, 0.15, 0.13),
    sage = rgb(0.25, 0.36, 0.21)
  let page, y
  function begin() {
    page = doc.addPage([595, 842])
    page.drawText("Plateful.", { x: 42, y: 783, font: serif, size: 30, color: ink })
    page.drawText(data.name + "  /  " + data.range, {
      x: 300,
      y: 787,
      font: bold,
      size: 11,
      color: sage,
    })
    page.drawRectangle({ x: 42, y: 718, width: 511, height: 41, color: rgb(0.91, 0.94, 0.88) })
    page.drawText(data.summary, { x: 54, y: 734, font: bold, size: 11, color: sage })
    page.drawText(disclaimer, { x: 42, y: 37, font: regular, size: 10, color: ink })
    page.drawText(String(doc.getPageCount()), { x: 536, y: 37, font: bold, size: 10, color: sage })
    y = 700
  }
  begin()
  for (const { left, right, heading } of data.lines) {
    if (y < (heading ? 121 : 82)) begin()
    const font = heading ? bold : regular,
      size = heading ? 12 : 11
    const color = heading ? sage : ink
    if (heading) y -= 8
    const rw = font.widthOfTextAtSize(right, size)
    const area = 495 - rw
    try {
      const w = font.widthOfTextAtSize(left, size)
      page.drawText(left, { x: 43, y, font, size: Math.min(size, (size * area) / w), color })
    } catch {
      // Standard PDF fonts omit some scripts. Render just that custom item with browser fonts.
      const c = document.createElement("canvas"),
        ctx = c.getContext("2d")
      ctx.font = "44px sans-serif"
      c.width = Math.ceil(ctx.measureText(left).width) + 10
      c.height = 64
      ctx.font = "44px sans-serif"
      ctx.fillStyle = "#4d2621"
      ctx.fillText(left, 2, 48)
      const img = await doc.embedPng(c.toDataURL())
      page.drawImage(img, { x: 43, y: y - 4, width: Math.min(area, c.width / 4), height: 16 })
    }
    if (right) page.drawText(right, { x: 552 - rw, y, font, size, color })
    y -= heading ? 23 : 21
  }
  return doc.save()
}
export async function sendExport(key, p, list) {
  const status = document.getElementById("export-status")
  const data = report(p, list)
  try {
    if (key === "share") {
      await navigator.share({ title: data.title, text: data.text })
      status.textContent = "Shared."
      return
    }
    if (key === "copy") {
      try {
        await navigator.clipboard.writeText(data.text)
        status.textContent = "Copied to clipboard."
      } catch {
        status.textContent = "Copy the selected text below."
        const field = document.createElement("textarea")
        field.setAttribute("aria-label", "Formatted text")
        field.value = data.text
        status.append(field)
        field.select()
      }
      return
    }
    status.textContent = "Preparing file…"
    const mime = {
      pdf: "application/pdf",
      csv: "text/csv;charset=utf-8",
      ics: "text/calendar;charset=utf-8",
    }
    const blob = new Blob([key === "pdf" ? await pdf(data) : data[key]], { type: mime[key] })
    const a = document.createElement("a")
    a.download = data.filename + "." + key
    a.href = URL.createObjectURL(blob)
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    status.textContent = "Download started."
  } catch (err) {
    status.textContent =
      err.name === "AbortError" ? "Sharing cancelled." : "Couldn’t export. Try again or copy the text."
  }
}
