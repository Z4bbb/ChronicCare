import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useTheme } from "@/hooks/useTheme"
import type { ThemePreference } from "@/lib/theme"

const OPTIONS: { value: ThemePreference; label: string; icon: LucideIcon; hint: string }[] = [
  { value: "light", label: "Light", icon: Sun, hint: "Always use the light theme." },
  { value: "dark", label: "Dark", icon: Moon, hint: "Always use the dark theme." },
  { value: "system", label: "System", icon: Monitor, hint: "Match your device's setting." },
]

export function AppearanceSection() {
  const { preference, dark, setPreference } = useTheme()
  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>Choose how ChronicCare looks. This is saved on this device and browser.</CardDescription>
      </CardHeader>
      <CardContent>
        <fieldset>
          <legend className="sr-only">Theme</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {OPTIONS.map(({ value, label, icon: Icon, hint }) => (
              <label
                key={value}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm transition-colors hover:bg-muted has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 ${
                  preference === value ? "border-primary bg-primary/5" : ""
                }`}
              >
                <input
                  type="radio"
                  name="theme"
                  value={value}
                  checked={preference === value}
                  onChange={() => setPreference(value)}
                  className="sr-only"
                />
                <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="mt-3 text-xs text-muted-foreground" aria-live="polite">
          Currently showing the {dark ? "dark" : "light"} theme.
        </p>
      </CardContent>
    </Card>
  )
}
