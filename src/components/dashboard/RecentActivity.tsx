import {
  Activity,
  Calendar,
  CheckSquare,
  CircleAlert,
  ClipboardCheck,
  Phone,
  type LucideIcon,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useRecentActivity } from "@/hooks/useRecentActivity"
import { formatActivityTime } from "@/lib/recentActivity"

const activityTypes: Record<string, { label: string; icon: LucideIcon }> = {
  appointment_scheduled: { label: "Appointment scheduled", icon: Calendar },
  engagement_review: { label: "Engagement review", icon: ClipboardCheck },
  patient_contact: { label: "Patient contact", icon: Phone },
  task_completed: { label: "Task completed", icon: CheckSquare },
}

/** Known types get a friendly label; unknown ones are humanised ("some_type" -> "Some type"). */
function describeType(type: string) {
  const known = activityTypes[type]
  if (known) return known
  const text = type.replace(/_/g, " ").trim()
  return { label: text ? text.charAt(0).toUpperCase() + text.slice(1) : "Activity", icon: Activity }
}

export function RecentActivity() {
  const state = useRecentActivity()

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>Latest updates across your team</CardDescription>
      </CardHeader>
      <CardContent>
        {state.status === "loading" && (
          <ul className="divide-y" role="status" aria-label="Loading recent activity">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="size-8 shrink-0 animate-pulse rounded-full bg-muted" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
                </div>
              </li>
            ))}
          </ul>
        )}

        {state.status === "error" && (
          <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Couldn't load recent activity. {state.message}</span>
          </p>
        )}

        {state.status === "ready" && state.items.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">No recent activity.</p>
        )}

        {state.status === "ready" && state.items.length > 0 && (
          <ul className="divide-y">
            {state.items.map((item) => {
              const { label, icon: Icon } = describeType(item.activityType)
              const details = [
                label,
                item.actorName && `by ${item.actorName}`,
                item.patientName && `Patient: ${item.patientName}`,
              ].filter(Boolean)
              return (
                <li key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <Icon className="size-4" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{item.description?.trim() || label}</p>
                    <p className="truncate text-xs text-muted-foreground">{details.join(" · ")}</p>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {formatActivityTime(item.createdAt)}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
