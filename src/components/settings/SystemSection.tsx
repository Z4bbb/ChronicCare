import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

/** Development builds have no meaningful build time (it is just when the dev server started). */
function buildLabel(): string {
  if (import.meta.env.DEV) return "Development build"
  const date = new Date(__BUILD_TIME__)
  return Number.isNaN(date.getTime())
    ? "Unknown"
    : date.toLocaleString("en-US", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }) + " (Manila time)"
}

export function SystemSection() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>System information</CardTitle>
        <CardDescription>Useful when reporting a problem.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">Application</dt>
            <dd className="mt-0.5 text-sm">ChronicCare</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Version</dt>
            <dd className="mt-0.5 text-sm">{__APP_VERSION__}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Build</dt>
            <dd className="mt-0.5 text-sm">{buildLabel()}</dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  )
}
