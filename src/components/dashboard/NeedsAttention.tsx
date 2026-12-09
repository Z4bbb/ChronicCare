import { useState } from "react"
import { AlarmClock, CalendarClock, UserMinus, UserX, type LucideIcon } from "lucide-react"
import { MetricCard } from "@/components/dashboard/MetricCard"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import type { MetricResult } from "@/hooks/useDashboardMetrics"
import { attentionQueries } from "@/lib/dashboardMetrics"

interface Definition {
  id: string
  label: string
  caption: string
  icon: LucideIcon
  /** The list the card opens, with its filter already applied. */
  to: string
  urgent: boolean
  fetch: () => Promise<number>
}

const definitions: Definition[] = [
  {
    id: "overdue-tasks",
    label: "Overdue tasks",
    caption: "Open and past their due date",
    icon: AlarmClock,
    to: "/tasks?due=overdue",
    urgent: true,
    fetch: attentionQueries.overdueTasks,
  },
  {
    id: "past-due-appointments",
    label: "Past-due appointments",
    caption: "Still scheduled after their time",
    icon: CalendarClock,
    to: "/appointments?attention=past-due",
    urgent: true,
    fetch: attentionQueries.pastDueAppointments,
  },
  {
    id: "unassigned-appointments",
    label: "Unassigned upcoming appointments",
    caption: "Scheduled with no employee",
    icon: UserX,
    to: "/appointments?attention=unassigned",
    urgent: false,
    fetch: attentionQueries.unassignedUpcomingAppointments,
  },
  {
    id: "no-coordinator",
    label: "Patients without a coordinator",
    caption: "Active patients with no coordinator",
    icon: UserMinus,
    to: "/patients?coordinator=none",
    urgent: false,
    fetch: attentionQueries.patientsWithoutCoordinator,
  },
]

/** One count, loaded on its own so a failure here never hides the other cards. */
function AttentionMetric({ def }: { def: Definition }) {
  const [attempt, setAttempt] = useState(0)
  const state = useAsyncResult(`${def.id}:${attempt}`, def.fetch)

  const result: MetricResult =
    state.status === "ready" ? { status: "ready", value: state.data } : state
  return (
    <MetricCard
      label={def.label}
      caption={def.caption}
      icon={def.icon}
      result={result}
      to={def.to}
      urgent={def.urgent}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  )
}

/** Owner/manager only: the caller must not render this for employees. */
export function NeedsAttention() {
  return (
    <section aria-labelledby="needs-attention-heading" className="mt-6">
      <h2 id="needs-attention-heading" className="mb-3 text-sm font-medium text-muted-foreground">
        Needs attention
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {definitions.map((def) => (
          <AttentionMetric key={def.id} def={def} />
        ))}
      </div>
    </section>
  )
}
