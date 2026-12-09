import { CircleAlert } from "lucide-react"
import { Link } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import type { DashboardMetric } from "@/hooks/useDashboardMetrics"

interface Props extends Omit<DashboardMetric, "id"> {
  /** Makes the whole card a link to a filtered list. Not applied while the count is in an error state. */
  to?: string
  /** Highlights the count while it is above zero. */
  urgent?: boolean
  /** Shown in the error state. */
  onRetry?: () => void
}

export function MetricCard({ label, caption, icon: Icon, result, to, urgent, onRetry }: Props) {
  const isError = result.status === "error"
  const linked = to !== undefined && !isError

  const card = (
    <Card className={linked ? "transition-colors group-hover/metric:bg-muted/40" : undefined}>
      <CardContent className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
          {result.status === "loading" && (
            <div className="mt-2 h-7 w-16 animate-pulse rounded bg-muted" role="status" aria-label={`Loading ${label}`} />
          )}
          {result.status === "ready" && (
            <p className={`mt-1 text-2xl font-semibold tracking-tight ${urgent && result.value > 0 ? "text-destructive" : ""}`}>
              {result.value.toLocaleString()}
            </p>
          )}
          {isError && <p className="mt-1 text-2xl font-semibold tracking-tight text-muted-foreground">—</p>}
          {isError ? (
            <div className="mt-1 flex flex-wrap items-center gap-x-2">
              <p role="alert" className="flex min-w-0 items-center gap-1 text-xs text-destructive">
                <CircleAlert className="size-3 shrink-0" aria-hidden />
                <span className="truncate" title={result.message}>Couldn't load. {result.message}</span>
              </p>
              {onRetry && (
                <Button type="button" variant="ghost" size="xs" onClick={onRetry}>
                  Try again
                </Button>
              )}
            </div>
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

  if (!linked) return card
  return (
    <Link
      to={to}
      aria-label={result.status === "ready" ? `${label}: ${result.value.toLocaleString()}. View list` : `${label}. View list`}
      className="group/metric block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {card}
    </Link>
  )
}
