export const THEME_STORAGE_KEY = "chroniccare-theme"
export const THEMES = ["light", "dark", "system"] as const
export type ThemePreference = (typeof THEMES)[number]

const DARK_QUERY = "(prefers-color-scheme: dark)"

/** A stored value as a preference; anything missing or unrecognised means "system". */
export function parseTheme(value: unknown): ThemePreference {
  return value === "light" || value === "dark" || value === "system" ? value : "system"
}

export function readStoredTheme(): ThemePreference {
  try {
    return parseTheme(localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return "system" // storage blocked or unavailable
  }
}

/** Whether a preference currently shows the dark palette. Mirrors the inline script in index.html. */
export function isDark(pref: ThemePreference): boolean {
  if (pref === "dark") return true
  if (pref === "light") return false
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches
}

export function applyTheme(pref: ThemePreference): void {
  const dark = isDark(pref)
  document.documentElement.classList.toggle("dark", dark)
  document.documentElement.style.colorScheme = dark ? "dark" : "light"
}

const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

/** Saves (best effort), applies and announces a preference. The change applies even if saving fails. */
export function setTheme(pref: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref)
  } catch {
    // Private mode or blocked storage: the theme still applies for this page view.
  }
  applyTheme(pref)
  notify()
}

/** For useSyncExternalStore: re-reads when the preference changes here or in another tab. */
export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY || e.key === null) {
      applyTheme(readStoredTheme())
      listener()
    }
  }
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

/** Once at startup: applies the saved theme and keeps "system" in step with the operating system. */
export function initTheme(): void {
  applyTheme(readStoredTheme())
  if (typeof window.matchMedia === "function") {
    window.matchMedia(DARK_QUERY).addEventListener("change", () => {
      if (readStoredTheme() === "system") {
        applyTheme("system")
        notify()
      }
    })
  }
}
