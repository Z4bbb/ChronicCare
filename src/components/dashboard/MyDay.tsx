import { useState, type ReactNode } from "react"
import { CircleAlert } from "lucide-react"
import { Link } from "react-router-dom"
import { useAuth } from "@/auth/useAuth"
import { TaskPriorityBadge } from "@/components/patients/badges"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { formatDateTime, humanize } from "@/lib/datetime"
import {
  fetchMyNextAppointments,
  fetchMyOverdueTasks,
  fetchMyTasksDueToday,
  type MyDayAppointment,
  type MyDayList,
  type MyDayPatient,
  type MyDayTask,
} from "@/lib/myDay"

const linkClass = "rounded-sm hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

function PatientLink({ patient }: { patient: MyDayPatient | null }) {
  if (!patient) return null
  return (
    <Link to={`/patients/${patient.id}`} className={linkClass}>
      {patient.name || patient.code}
    </Link>
  )
}

interface SectionProps<T> {
  title: string
  empty: string
  /** The page that lists everything, opened with the matching filter. */
  to: string
  viewAll: string
  userId: string
  load: (userId: string) => Promise<MyDayList<T>>
  row: (item: T) => ReactNode
}

/** One list, loaded on its own so a failure here never hides the others. */
function Section<T extends { id: string }>({ title, empty, to, viewAll, userId, load, row }: SectionProps<T>) {
  const [attempt, setAttempt] = useState(0)
  const state = useAsyncResult(`${title}:${userId}:${attempt}`, () => load(userId))

  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {state.status === "ready" && (
          <span className="text-xs text-muted-foreground" aria-label={`${state.data.total} in total`}>
            {state.data.total}
          </span>
        )}
      </div>

      {state.status === "loading" && (
        <ul className="flex flex-col gap-2" role="status" aria-label={`Loading ${title}`}>
          {[0, 1, 2].map((i) => (
            <li key={i} className="h-8 animate-pulse rounded bg-muted" />
          ))}
        </ul>
      )}

      {state.status === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Couldn't load. {state.message}</span>
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}

      {state.status === "ready" && state.data.rows.length === 0 && (
        <p className="py-3 text-sm text-muted-foreground">{empty}</p>
      )}

      {state.status === "ready" && state.data.rows.length > 0 && (
        <>
          <ul className="divide-y rounded-lg border">
            {state.data.rows.map((item) => (
              <li key={item.id} className="px-3 py-2 text-sm">
                {row(item)}
              </li>
            ))}
          </ul>
          <Link to={to} className={`${linkClass} self-start text-xs text-muted-foreground`}>
            {viewAll}
            {state.data.total > state.data.rows.length ? ` (${state.data.total})` : ""}
          </Link>
        </>
      )}
    </section>
  )
}

const taskRow = (t: MyDayTask) => (
  <div className="flex flex-col gap-0.5">
    <p className="truncate font-medium" title={t.title}>
      {t.title}
    </p>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <TaskPriorityBadge priority={t.priority} />
      <span>{formatDateTime(t.dueDate) || "No due date"}</span>
      <PatientLink patient={t.patient} />
    </div>
  </div>
)

const appointmentRow = (a: MyDayAppointment) => (
  <div className="flex flex-col gap-0.5">
    <p className="truncate font-medium">{a.type?.trim() ? humanize(a.type) : "Appointment"}</p>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span>{formatDateTime(a.date) || "—"}</span>
      {a.patient ? <PatientLink patient={a.patient} /> : <span>Patient unavailable</span>}
    </div>
  </div>
)

/** Employee only: the caller must not render this for owners and managers. */
export function MyDay() {
  const { profile } = useAuth()
  // The dashboard is only reachable signed in; without a profile there is nothing to scope the lists to.
  if (!profile) return null

  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle>My day</CardTitle>
        <CardDescription>Your open tasks and upcoming appointments</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <Section
          title="Overdue tasks"
          empty="No overdue tasks."
          to="/tasks?due=overdue"
          viewAll="View overdue tasks"
          userId={profile.id}
          load={fetchMyOverdueTasks}
          row={taskRow}
        />
        <Section
          title="Due today"
          empty="Nothing is due today."
          to="/tasks?due=today"
          viewAll="View tasks due today"
          userId={profile.id}
          load={fetchMyTasksDueToday}
          row={taskRow}
        />
        <Section
          title="Next appointments"
          empty="No upcoming appointments."
          to="/appointments"
          viewAll="View appointments"
          userId={profile.id}
          load={fetchMyNextAppointments}
          row={appointmentRow}
        />
      </CardContent>
    </Card>
  )
}
