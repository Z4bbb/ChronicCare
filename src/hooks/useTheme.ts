import { useSyncExternalStore } from "react"
import { isDark, parseTheme, readStoredTheme, setTheme, subscribeTheme, type ThemePreference } from "@/lib/theme"

// The snapshot is a primitive string ("preference|dark"), so React re-renders when either part changes,
// including the OS flipping while the preference is "system".
const snapshot = () => {
  const pref = readStoredTheme()
  return `${pref}|${isDark(pref)}`
}

/** The saved theme preference and whether it currently resolves to dark. */
export function useTheme(): { preference: ThemePreference; dark: boolean; setPreference: (pref: ThemePreference) => void } {
  const [pref, dark] = useSyncExternalStore(subscribeTheme, snapshot, () => "system|false").split("|")
  return { preference: parseTheme(pref), dark: dark === "true", setPreference: setTheme }
}
