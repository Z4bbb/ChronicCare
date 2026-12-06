import type { User } from "@supabase/supabase-js"
import type { Role } from "./roles"

// Mirrors public.profiles (only the columns the app reads).
export interface Profile {
  id: string
  full_name: string
  email: string | null
  role: Role
  is_active: boolean
}

export interface AuthContextValue {
  user: User | null
  profile: Profile | null
  role: Role | null
  /** True until the session is restored and, if signed in, the profile is resolved. */
  loading: boolean
  /** Why the last sign-in was rejected after authenticating (missing/inactive profile, etc.). */
  authError: string | null
  /** Returns an error message, or null on success. */
  signIn: (email: string, password: string) => Promise<string | null>
  logout: () => Promise<void>
}
