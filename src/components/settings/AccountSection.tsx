import { useRef, useState } from "react"
import { CircleAlert, Loader2, LogOut } from "lucide-react"
import { useAuth } from "@/auth/useAuth"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export function AccountSection() {
  const { logout } = useAuth()
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false) // blocks a second click before React re-renders
  const [error, setError] = useState<string | null>(null)

  async function signOut() {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      await logout() // on success the session ends and the app returns to the sign-in page
    } catch {
      setError("We couldn't sign you out. Please try again.")
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Account</CardTitle>
        <CardDescription>Sign out of ChronicCare on this device.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div>
          <Button type="button" variant="outline" onClick={() => void signOut()} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <LogOut aria-hidden />}
            {busy ? "Signing out…" : "Sign out"}
          </Button>
        </div>
        {error && (
          <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </p>
        )}
      </CardContent>
    </Card>
  )
}
