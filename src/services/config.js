export async function loadConfig(fetcher = fetch) {
  const response = await fetcher("/config.json", { signal: AbortSignal.timeout(10000), cache: "no-store" })
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("The website's configuration API is missing. Deploy the project's Vercel configuration and built dist folder. See docs/VERCEL.md in the repository.")
  const cfg = await response.json()
  if (!response.ok) throw Error(cfg?.error || "The website's database connection is not configured.")
  if (!cfg || !(cfg.url === null || typeof cfg.url === "string" && /^https:\/\//.test(cfg.url)) || typeof cfg.key !== "string" || !cfg.key.trim())
    throw Error("The website returned an invalid database configuration. Check its Supabase environment variables.")
  return { url: cfg.url, key: cfg.key }
}
