import { useState, type ReactNode } from "react"
import { CircleAlert, CircleCheck, Loader2 } from "lucide-react"
import { Link } from "react-router-dom"
import { AccessControls } from "@/components/employees/AccessControls"
import { EmployeeStatusBadge, RoleBadge } from "@/components/employees/EmployeeBadges"
import { AppointmentStatusBadge, TaskStatusBadge } from "@/components/patients/badges"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { formatDate, formatDateTime } from "@/lib/datetime"
import { DETAIL_LIST_LIMIT, fetchEmployeeDetail, openTaskCount, type EmployeeDetail } from "@/lib/employees"
import { taskDueState } from "@/lib/tasks"

const linkClass = "rounded-sm font-medium hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

interface Props {
  open: boolean
  employeeId: string | null
  /** The signed-in user. */
  currentUserId: string | null
  /** Only owners may change roles and account status. */
  canManageAccess: boolean
  onOpenChange: (open: boolean) => void
  /** Called after an access change was accepted; the caller refreshes the directory. */
  onChanged: () => void
}

export function EmployeeDetailSheet({ open, employeeId, currentUserId, canManageAccess, onOpenChange, onChanged }: Props) {
  return (
    <Sheet open={open && employeeId !== null} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto data-[side=right]:sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Employee</SheetTitle>
          <SheetDescription>Profile, current workload and assigned work.</SheetDescription>
        </SheetHeader>
        {/* Mounted only while open, so each opening starts from fresh data. */}
        {employeeId && (
          <Body key={employeeId} employeeId={employeeId} currentUserId={currentUserId} canManageAccess={canManageAccess} onChanged={onChanged} />
        )}
      </SheetContent>
    </Sheet>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm break-words">{children}</dd>
    </div>
  )
}

function Stat({ label, value, alert }: { label: string; value: number; alert?: boolean }) {
  return (
    <div className="rounded-lg border px-3 py-2">
      <p className={`text-lg font-semibold ${alert && value > 0 ? "text-destructive" : ""}`}>{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

function Section({ title, shown, total, children }: { title: string; shown: number; total: number; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
      {total > shown && (
        <p className="text-xs text-muted-foreground">
          Showing the first {shown} of {total}.
        </p>
      )}
    </section>
  )
}

const none = (text: string) => <p className="text-sm text-muted-foreground">{text}</p>

function Body({ employeeId, currentUserId, canManageAccess, onChanged }: Omit<Props, "open" | "onOpenChange"> & { employeeId: string }) {
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const state = useAsyncResult(`employee:${employeeId}:${attempt}`, () => fetchEmployeeDetail(employeeId))

  if (state.status === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 px-4 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Loading employee…
      </p>
    )
  }
  if (state.status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 px-4 text-sm text-destructive">
        <span className="flex items-start gap-2">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Couldn't load this employee. {state.message}</span>
        </span>
        <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </div>
    )
  }
  if (state.data === null) {
    return (
      <div className="px-4 text-sm">
        <p className="font-medium">Employee not found</p>
        <p className="mt-1 text-muted-foreground">It doesn't exist or you don't have access to it.</p>
      </div>
    )
  }

  const d: EmployeeDetail = state.data
  const { profile, workload } = d
  return (
    <div className="flex flex-col gap-5 px-4 pb-6">
      {notice && (
        <p role="status" className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span>{notice}</span>
        </p>
      )}

      {!profile.isActive && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
          This account is inactive. They can't sign in. Their patients, appointments and tasks are still assigned to them.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3">
        <Field label="Name">{profile.fullName}</Field>
        <Field label="Email">{profile.email ?? <span className="text-muted-foreground">No email on file</span>}</Field>
        <Field label="Role"><RoleBadge role={profile.role} /></Field>
        <Field label="Status"><EmployeeStatusBadge isActive={profile.isActive} /></Field>
        <Field label="Account created">{formatDate(profile.createdAt) || <span className="text-muted-foreground">—</span>}</Field>
      </dl>

      {canManageAccess && (
        <AccessControls
          key={`${profile.role}:${profile.isActive}`}
          employee={profile}
          workload={workload}
          isSelf={profile.id === currentUserId}
          onChanged={(message) => {
            setNotice(message)
            setAttempt((n) => n + 1)
            onChanged()
          }}
        />
      )}

      <section aria-labelledby="workload-heading" className="flex flex-col gap-2">
        <h3 id="workload-heading" className="text-sm font-medium">Current workload</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Active patients" value={workload.activePatients} />
          <Stat label="Open tasks" value={openTaskCount(workload)} />
          <Stat label="Overdue tasks" value={workload.overdueTasks} alert />
          <Stat label="Upcoming appointments" value={workload.upcomingAppointments} />
        </div>
        <p className="text-xs text-muted-foreground">
          Tasks: {workload.pendingTasks} pending · {workload.inProgressTasks} in progress · {workload.completedTasks} completed (all time).
          Patients and appointments count current assignments only, not history.
        </p>
      </section>

      <Section title="Active patient assignments" shown={d.patients.length} total={workload.activePatients}>
        {d.patients.length === 0 ? (
          none("No active patient assignments.")
        ) : (
          <ul className="divide-y rounded-lg border">
            {d.patients.map((p) => (
              <li key={p.assignmentId} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <Link to={`/patients/${p.patientId}`} className={`${linkClass} font-mono`}>{p.patientCode}</Link>
                <span className="text-xs text-muted-foreground">Since {formatDate(p.assignedAt) || "—"}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Open tasks" shown={d.openTasks.length} total={openTaskCount(workload)}>
        {d.openTasks.length === 0 ? (
          none("No open tasks.")
        ) : (
          <ul className="divide-y rounded-lg border">
            {d.openTasks.map((t) => (
              <li key={t.id} className="flex flex-col gap-1 px-3 py-2 text-sm">
                <Link to={`/tasks?open=${t.id}`} className={linkClass}>{t.title}</Link>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <TaskStatusBadge status={t.status} />
                  <span>{t.dueDate ? `Due ${formatDateTime(t.dueDate)}` : "No due date"}</span>
                  {taskDueState(t.status, t.dueDate) === "overdue" && <Badge variant="destructive">Overdue</Badge>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Upcoming appointments" shown={d.upcomingAppointments.length} total={workload.upcomingAppointments}>
        {d.upcomingAppointments.length === 0 ? (
          none("No upcoming appointments.")
        ) : (
          <ul className="divide-y rounded-lg border">
            {d.upcomingAppointments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <Link to={`/appointments?open=${a.id}`} className={linkClass}>{formatDateTime(a.appointmentDate)}</Link>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {a.appointmentType}
                  <AppointmentStatusBadge status={a.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <p className="sr-only">Lists show at most {DETAIL_LIST_LIMIT} items each.</p>
    </div>
  )
}
