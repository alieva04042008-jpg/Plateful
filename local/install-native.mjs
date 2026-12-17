import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const cache = resolve(root, ".cache/native")
const authRoot = resolve(cache, "gotrue-v2.186.0")
const restRoot = resolve(cache, "postgrest-v13.0.7")
export const binaries = {
  auth: resolve(authRoot, "usr/local/bin/auth"),
  migrations: resolve(authRoot, "usr/local/etc/auth/migrations"),
  rest: resolve(restRoot, "postgrest"),
}

async function response(url, headers = {}) {
  const result = await fetch(url, { headers, signal: AbortSignal.timeout(60000) })
  if (!result.ok) throw Error(`Download failed (${result.status}): ${new URL(url).hostname}`)
  return result
}
async function download(url, target, digest, headers) {
  const bytes = Buffer.from(await (await response(url, headers)).arrayBuffer())
  if (digest && "sha256:" + createHash("sha256").update(bytes).digest("hex") !== digest)
    throw Error("Downloaded archive checksum does not match: " + new URL(url).hostname)
  writeFileSync(target, bytes)
}
function members(archive) {
  return execFileSync("tar", ["-tf", archive], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })
    .trim().split("\n")
}
function extract(archive, directory, files) {
  mkdirSync(directory, { recursive: true })
  execFileSync("tar", ["-xf", archive, "--no-same-owner", "-C", directory, ...files])
}

export async function installNative() {
  if (process.platform !== "linux" || process.arch !== "x64")
    throw Error("Native startup currently supports Linux x64 (including WSL). Use Docker or hosted Supabase on other platforms.")
  mkdirSync(cache, { recursive: true })
  if (!existsSync(binaries.auth) || !existsSync(binaries.migrations)) {
    console.log("Downloading Supabase Auth v2.186.0…")
    const tokenUrl = "https://ghcr.io/token?" + new URLSearchParams({
      service: "ghcr.io", scope: "repository:supabase/gotrue:pull",
    })
    const { token } = await (await response(tokenUrl)).json()
    const headers = {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json",
    }
    // The official v2.186.0 linux/amd64 image, pinned to its content digest.
    const digest = "sha256:9b387cd7896c3f2ea4e72e0311b1ce727ef61d3b2a3a9789cc4935925dfe9d67"
    const registry = "https://ghcr.io/v2/supabase/gotrue"
    const manifest = await (await response(registry + "/manifests/" + digest, headers)).json()
    for (const layer of manifest.layers.toReversed()) {
      const archive = resolve(cache, "auth-layer.tar.gz")
      try {
        await download(registry + "/blobs/" + layer.digest, archive, layer.digest, headers)
        const files = members(archive).filter(name =>
          /^(?:\.\/)?usr\/local\/(?:bin\/auth|etc\/auth\/migrations\/[^/]+\.sql)$/.test(name),
        )
        if (files.length) extract(archive, authRoot, files)
      } finally {
        rmSync(archive, { force: true })
      }
      if (existsSync(binaries.auth) && existsSync(binaries.migrations)) break
    }
    if (!existsSync(binaries.auth) || !existsSync(binaries.migrations))
      throw Error("The official Auth image did not contain its executable and migrations.")
    chmodSync(binaries.auth, 0o755)
  }
  if (!existsSync(binaries.rest)) {
    console.log("Downloading PostgREST v13.0.7…")
    const release = await (await response("https://api.github.com/repos/PostgREST/postgrest/releases/tags/v13.0.7")).json()
    const asset = release.assets.find(asset => asset.name.endsWith("linux-static-x86-64.tar.xz"))
    if (!asset) throw Error("The PostgREST release has no Linux x64 archive.")
    const archive = resolve(cache, "postgrest.tar.xz")
    try {
      await download(asset.browser_download_url, archive, asset.digest)
      const files = members(archive).filter(name => /^(?:\.\/)?postgrest$/.test(name))
      if (files.length !== 1) throw Error("Unexpected PostgREST archive layout.")
      extract(archive, restRoot, files)
      chmodSync(binaries.rest, 0o755)
    } finally {
      rmSync(archive, { force: true })
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await installNative()
