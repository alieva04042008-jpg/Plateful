import { readdirSync, readFileSync } from "node:fs"

export function migrations() {
  const directory = new URL("../supabase/migrations/", import.meta.url)
  return readdirSync(directory).filter(name => name.endsWith(".sql")).sort()
    .map(name => ({ name, sql: readFileSync(new URL(name, directory), "utf8") }))
}
