export const keyStorageKey = "plateful.gemini-key.v1"

export function createKeyStore({ storage = () => globalThis.localStorage } = {}) {
  let temporary = null, remember = true
  const backend = () => typeof storage === "function" ? storage() : storage
  function saved() {
    try { return backend().getItem(keyStorageKey)?.trim() || "" }
    catch { return "" }
  }
  return {
    get: () => temporary ?? saved(),
    shouldRemember: () => remember,
    set(value, keep = true) {
      temporary = value.trim()
      remember = keep
      try {
        if (keep && temporary) {
          backend().setItem(keyStorageKey, temporary)
          temporary = null
        } else backend().removeItem(keyStorageKey)
        return true
      } catch { return false }
    },
    clear() {
      temporary = ""
      remember = true
      try { backend().removeItem(keyStorageKey); temporary = null; return true }
      catch { return false }
    },
  }
}
