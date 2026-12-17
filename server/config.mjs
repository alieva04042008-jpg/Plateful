export function hostedConfig(settings = process.env) {
  const url = settings.SUPABASE_URL?.trim().replace(/\/$/, "")
  const key = (settings.SUPABASE_PUBLISHABLE_KEY || settings.SUPABASE_ANON_KEY)?.trim()
  if (!url || !key)
    throw Error("Database setup is missing. Add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in your Vercel environment variables, then redeploy. See the Vercel setup guide in the repository.")
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url))
    throw Error("SUPABASE_URL must be your hosted Supabase project URL, such as https://YOUR_PROJECT_REF.supabase.co.")
  let publicKey = /^sb_publishable_[\w-]+$/.test(key)
  if (!publicKey && /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) {
    try { publicKey = JSON.parse(Buffer.from(key.split(".")[1], "base64url")).role === "anon" }
    catch {}
  }
  if (!publicKey)
    throw Error("Use a Supabase publishable key or legacy anon key. Secret and service-role keys must not be used for browser configuration.")
  return { url, key }
}
