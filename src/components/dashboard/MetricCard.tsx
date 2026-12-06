import { cn } from "cn"
import { Card, CardContent } from "@/components/ui/card"
import type { Metric } from "@/data/placeholder"

export function MetricCard({ label, value, change, icon: Icon, tone = "default" }: Metric) {
  const danger = tone === "danger"
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
          <p className={cn("mt-1 text-xs", danger ? "text-destructive" : "text-muted-foreground")}>{change}</p>
        </div>
        <div
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-lg",
            danger ? "bg-destructive/10 text-destructive" : "bg-accent text-accent-foreground"
          )}
        >
          <Icon className="size-4.5" aria-hidden />
        </div>
      </CardContent>
    </Card>
  )
}
