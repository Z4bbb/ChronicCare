import { CircleAlert } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import type { DashboardMetric } from "@/hooks/useDashboardMetrics"

export function MetricCard({ label, caption, icon: Icon, result }: Omit<DashboardMetric, "id">) {
  const isError = result.status === "error"
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
          {result.status === "loading" && (
            <div className="mt-2 h-7 w-16 animate-pulse rounded bg-muted" role="status" aria-label={`Loading ${label}`} />
          )}
          {result.status === "ready" && (
            <p className="mt-1 text-2xl font-semibold tracking-tight">{result.value.toLocaleString()}</p>
          )}
          {isError && <p className="mt-1 text-2xl font-semibold tracking-tight text-muted-foreground">—</p>}
          {isError ? (
            <p role="alert" className="mt-1 flex items-center gap-1 text-xs text-destructive">
              <CircleAlert className="size-3 shrink-0" aria-hidden />
              <span className="truncate" title={result.message}>Couldn't load. {result.message}</span>
            </p>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">{caption}</p>
          )}
        </div>
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Icon className="size-4.5" aria-hidden />
        </div>
      </CardContent>
    </Card>
  )
}
