import("/app.js").catch(() => {
  const section = document.createElement("section")
  section.className = "card saved"
  const heading = document.createElement("h2")
  heading.textContent = "Couldn’t start your planner"
  const message = document.createElement("p")
  message.textContent = "Something didn’t load. Please refresh the page and try again."
  const retry = document.createElement("button")
  retry.className = "primary"
  retry.textContent = "Reload"
  retry.addEventListener("click", () => location.reload())
  section.append(heading, message, retry)
  document.getElementById("app").replaceChildren(section)
})
