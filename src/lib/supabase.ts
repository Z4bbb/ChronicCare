import { createClient } from "@supabase/supabase-js"

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

const missing = [
  !supabaseUrl && "VITE_SUPABASE_URL",
  !supabaseAnonKey && "VITE_SUPABASE_ANON_KEY",
].filter(Boolean)

if (missing.length > 0) {
  throw new Error(
    `Missing Supabase environment variable(s): ${missing.join(", ")}. ` +
      "Add them to .env.local (see .env.example) and restart the dev server."
  )
}

// Browser client: only ever use the public anon key here, never a service-role key.
export const supabase = createClient(supabaseUrl, supabaseAnonKey)
