import EmbeddedPostgres from "embedded-postgres"
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { parseEnv } from "node:util"
import { fileURLToPath } from "node:url"
import { setTimeout as delay } from "node:timers/promises"
import { installNative, binaries } from "./install-native.mjs"
import { migrations } from "./migrations.mjs"

const root = fileURLToPath(new URL("../", import.meta.url))
process.chdir(root)
if (existsSync(".env.hosted")) throw Error("Use npm run dev:hosted with the existing .env.hosted.")
await installNative()
if (!existsSync(".env")) {
  const keys = ["DB_PASSWORD", "REST_PASSWORD", "AUTH_PASSWORD", "JWT_SECRET"]
  writeFileSync(".env", keys.map(key => key + "=" + randomBytes(32).toString("hex")).join("\n") + "\n", {
    mode: 0o600, flag: "wx",
  })
}
const settings = parseEnv(readFileSync(".env", "utf8"))
for (const key of ["DB_PASSWORD", "REST_PASSWORD", "AUTH_PASSWORD", "JWT_SECRET"])
  if (!settings[key]) throw Error(key + " is missing in .env.")
const state = resolve(root, ".local")
const logs = resolve(state, "logs")
const sockets = resolve(state, "run")
for (const directory of [state, logs, sockets]) mkdirSync(directory, { recursive: true, mode: 0o700 })
const pgLog = message => appendFileSync(resolve(logs, "postgres.log"), String(message), { mode: 0o600 })
const postgres = new EmbeddedPostgres({
  databaseDir: resolve(state, "postgres"),
  user: "postgres",
  password: settings.DB_PASSWORD,
  port: 55320,
  persistent: true,
  authMethod: "scram-sha-256",
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-h", "127.0.0.1", "-k", sockets],
  onLog: pgLog,
  onError: pgLog,
})
const children = []
let database, closing = false
async function shutdown(code = 0) {
  if (closing) return
  closing = true
  await Promise.all(children.toReversed().map(child => new Promise(resolve => {
    if (child.exitCode !== null || child.signalCode) return resolve()
    const timer = setTimeout(() => { child.kill("SIGKILL"); resolve() }, 5000)
    child.once("exit", () => { clearTimeout(timer); resolve() })
    child.kill("SIGTERM")
  })))
  await database?.end().catch(() => {})
  await postgres.stop()
  process.exitCode = code
}
process.once("SIGINT", () => shutdown())
process.once("SIGTERM", () => shutdown())
function service(name, executable, env) {
  const log = openSync(resolve(logs, name + ".log"), "a", 0o600)
  const child = spawn(executable, [], { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", log, log] })
  closeSync(log)
  children.push(child)
  child.on("error", error => { console.error(name + ": " + error.message); shutdown(1) })
  child.on("exit", code => {
    if (!closing) { console.error(name + " stopped (" + code + "). See .local/logs/" + name + ".log"); shutdown(1) }
  })
  return child
}
async function ready(port, path, child) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (closing || child.exitCode !== null) throw Error("Service on port " + port + " stopped.")
    try {
      const result = await fetch("http://127.0.0.1:" + port + path, { signal: AbortSignal.timeout(1000) })
      if (result.ok || (port === 55322 && result.status === 404)) return
    } catch {}
    await delay(250)
  }
  throw Error("Service on port " + port + " is unavailable. See .local/logs/.")
}
try {
  if (!existsSync(resolve(state, "postgres/PG_VERSION"))) await postgres.initialise()
  await postgres.start()
  database = postgres.getPgClient("postgres", "127.0.0.1")
  await database.connect()
  if ((await database.query("select to_regnamespace('auth') is null as missing")).rows[0].missing) {
    const quote = value => "'" + value.replaceAll("'", "''") + "'"
    const bootstrap = readFileSync("local/bootstrap.sql", "utf8")
      .replace(/^\\getenv.*\n/gm, "")
      .replaceAll(":'authpw'", quote(settings.AUTH_PASSWORD))
      .replaceAll(":'restpw'", quote(settings.REST_PASSWORD))
    await database.query("begin;\n" + bootstrap + "\ncommit;")
  }
  const auth = service("auth", binaries.auth, {
    GOTRUE_API_HOST: "127.0.0.1", GOTRUE_API_PORT: "55321",
    API_EXTERNAL_URL: "http://localhost:3000/auth/v1", GOTRUE_SITE_URL: "http://localhost:3000",
    GOTRUE_DB_DRIVER: "postgres",
    GOTRUE_DB_DATABASE_URL: "postgres://auth_admin:" + encodeURIComponent(settings.AUTH_PASSWORD) + "@127.0.0.1:55320/postgres?sslmode=disable",
    GOTRUE_DB_MIGRATIONS_PATH: binaries.migrations,
    GOTRUE_JWT_SECRET: settings.JWT_SECRET, GOTRUE_JWT_AUD: "authenticated",
    GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated", GOTRUE_JWT_EXP: "3600",
    GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED: "true", GOTRUE_EXTERNAL_EMAIL_ENABLED: "false",
    GOTRUE_RATE_LIMIT_ANONYMOUS_USERS: "60",
  })
  await ready(55321, "/health", auth)
  if ((await database.query("select to_regclass('public.meal_plans') is null as missing")).rows[0].missing) {
    const sql = ["schema", "seed"].map(name => readFileSync("supabase/" + name + ".sql", "utf8")).join("\n")
    await database.query("begin;\n" + sql + "\ncommit;")
  }
  for (const migration of migrations()) await database.query(migration.sql)
  const rest = service("rest", binaries.rest, {
    PGRST_SERVER_HOST: "127.0.0.1", PGRST_SERVER_PORT: "55322",
    PGRST_DB_URI: "postgres://authenticator:" + encodeURIComponent(settings.REST_PASSWORD) + "@127.0.0.1:55320/postgres",
    PGRST_DB_SCHEMAS: "public", PGRST_DB_ANON_ROLE: "anon",
    PGRST_JWT_SECRET: settings.JWT_SECRET, PGRST_OPENAPI_MODE: "disabled",
  })
  await ready(55322, "/", rest)
  console.log("PostgreSQL, Supabase Auth and PostgREST are ready · 20 recipes · data in .local/postgres")
  const app = spawn(process.execPath, ["scripts/dev.mjs"], { cwd: root, env: process.env, stdio: "inherit" })
  children.push(app)
  app.on("error", error => { console.error(error.message); shutdown(1) })
  app.on("exit", code => { if (!closing) shutdown(code ?? 0) })
} catch (error) {
  let message = error?.message || "PostgreSQL could not start. See .local/logs/postgres.log."
  for (const secret of Object.values(settings)) message = message.replaceAll(secret, "[redacted]")
  console.error(message)
  await shutdown(1)
}
