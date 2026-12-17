import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { randomBytes } from "node:crypto"
import { execFileSync } from "node:child_process"
import { setTimeout as delay } from "node:timers/promises"
import { migrations } from "./migrations.mjs"
if (existsSync(".env.hosted"))
  throw Error(
    "Hosted settings are present. Use npm start or npm run dev:hosted, or move .env.hosted out of this directory for local mode.",
  )
try {
  execFileSync("docker", ["compose", "version"], { stdio: "pipe" })
} catch {
  console.error("Docker Compose is required for local mode. Install Docker with Compose v2 and start it, or use a hosted Supabase project (see docs/SETUP.md).")
  process.exit(1)
}
if (!existsSync(".env")) {
  const secrets = ["DB_PASSWORD", "REST_PASSWORD", "AUTH_PASSWORD", "JWT_SECRET"]
  writeFileSync(
    ".env",
    secrets.map((k) => k + "=" + randomBytes(32).toString("hex")).join("\n") + "\n",
    { mode: 0o600, flag: "wx" },
  )
}
const compose = (...args) => execFileSync("docker", ["compose", ...args], { stdio: "inherit" })
const psql = (input) =>
  execFileSync(
    "docker",
    ["compose", "exec", "-T", "db", "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres"],
    { input, encoding: "utf8" },
  ).trim()
compose("up", "-d", "--wait", "db")
if (psql("select to_regnamespace('auth') is null") === "t")
  psql("begin;\n" + readFileSync("local/bootstrap.sql", "utf8") + "\ncommit;")
compose("up", "-d")
async function wait(port, path) {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch("http://127.0.0.1:" + port + path)
      if (r.ok || (port === 55322 && r.status === 404)) return
    } catch {}
    await delay(1000)
  }
  throw Error("Service on port " + port + " unavailable. Check docker compose logs.")
}
await wait(55321, "/health")
if (psql("select to_regclass('public.meal_plans') is null") === "t") {
  const sql = ["schema", "seed"].map((f) => readFileSync("supabase/" + f + ".sql", "utf8")).join("\n")
  psql("begin;\n" + sql + "\ncommit;")
}
for (const migration of migrations()) psql(migration.sql)
psql("notify pgrst, 'reload schema';")
await wait(55322, "/")
console.log("Plateful database ready with " + psql("select count(*) from recipes") + " recipes.")
