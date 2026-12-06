import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import type { User } from "@supabase/supabase-js"
import { supabase } from "@/lib/supabase"
import { AuthContext } from "./auth-context"
import { isRole } from "./roles"
import type { AuthContextValue, Profile } from "./types"

interface ProfileState {
  userId: string
  profile: Profile | null
}

function describeSignInError(message: string): string {
  if (/failed to fetch|network/i.test(message)) {
    return "Unable to reach the server. Check your connection and try again."
  }
  if (/invalid login credentials/i.test(message)) return "Incorrect email or password."
  if (/email not confirmed/i.test(message)) return "Please confirm your email address before signing in."
  return message
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [initialized, setInitialized] = useState(false)
  const [profileState, setProfileState] = useState<ProfileState | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)

  // Session restore + auth changes. INITIAL_SESSION fires on subscribe.
  // The callback stays synchronous (no Supabase calls) to avoid auth deadlocks.
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user ?? null
      // Keep the same object for token refreshes so the profile isn't refetched.
      setUser((prev) => (prev?.id === next?.id ? prev : next))
      setInitialized(true)
    })
    return () => subscription.unsubscribe()
  }, [])

  const userId = user?.id

  // One profile request per signed-in user id.
  useEffect(() => {
    if (!userId) return
    let cancelled = false

    async function loadProfile(id: string) {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, email, role, is_active")
        .eq("id", id)
        .maybeSingle()
      if (cancelled) return

      let problem: string | null = null
      if (error) problem = "We couldn't load your profile. Please try again."
      else if (!data) problem = "No profile exists for this account. Contact your administrator."
      else if (!isRole(data.role)) problem = "Your account has an unrecognized role. Contact your administrator."
      else if (data.is_active !== true) problem = "Your account is inactive. Contact your administrator."

      if (problem || !data) {
        setAuthError(problem)
        setProfileState({ userId: id, profile: null })
        await supabase.auth.signOut()
        return
      }
      setProfileState({ userId: id, profile: data as Profile })
    }

    void loadProfile(userId)
    return () => {
      cancelled = true
    }
  }, [userId])

  const profile = userId && profileState?.userId === userId ? profileState.profile : null
  const loading = !initialized || (userId !== undefined && profileState?.userId !== userId)

  const signIn = useCallback(async (email: string, password: string) => {
    setAuthError(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error ? describeSignInError(error.message) : null
  }, [])

  const logout = useCallback(async () => {
    await supabase.auth.signOut()
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ user, profile, role: profile?.role ?? null, loading, authError, signIn, logout }),
    [user, profile, loading, authError, signIn, logout]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
