import("/app.js").catch(() => {
  const section = document.createElement("section")
  section.className = "card saved"
  const heading = document.createElement("h2")
  heading.textContent = "Couldn’t start your planner"
  const message = document.createElement("p")
  message.textContent = "The application files could not load. Reload the page. If the problem continues, check that the deployment builds the project and serves the dist folder."
  const retry = document.createElement("button")
  retry.className = "primary"
  retry.textContent = "Reload"
  retry.addEventListener("click", () => location.reload())
  section.append(heading, message, retry)
  document.getElementById("app").replaceChildren(section)
})
