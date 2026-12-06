import { Calendar, CheckSquare, TriangleAlert, UserPlus, type LucideIcon } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { recentActivity, type ActivityKind } from "@/data/placeholder"

const icons: Record<ActivityKind, LucideIcon> = {
  appointment: Calendar,
  task: CheckSquare,
  alert: TriangleAlert,
  patient: UserPlus,
}

export function RecentActivity() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>Latest updates across your team</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {recentActivity.map((item) => {
            const Icon = icons[item.kind]
            const alert = item.kind === "alert"
            return (
              <li key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div
                  className={
                    "flex size-8 shrink-0 items-center justify-center rounded-full " +
                    (alert ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")
                  }
                >
                  <Icon className="size-4" aria-hidden />
                </div>
                <p className="min-w-0 flex-1 truncate text-sm">{item.text}</p>
                <span className="shrink-0 text-xs text-muted-foreground">{item.time}</span>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}
