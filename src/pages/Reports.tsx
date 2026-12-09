import { useState, type ReactNode } from "react"
import { useSearchParams } from "react-router-dom"
import { PageHeader } from "@/components/layout/PageHeader"
import { PeriodSelector } from "@/components/reports/PeriodSelector"
import { ReportCard } from "@/components/reports/ReportCard"
import { StatusBreakdown } from "@/components/reports/StatusBreakdown"
import { TrendChart } from "@/components/reports/TrendChart"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { formatPlainDate } from "@/lib/datetime"
import { TASK_PRIORITIES, TASK_STATUSES } from "@/lib/tasks"
import { APPOINTMENT_STATUSES } from "@/lib/appointments"
import { formatRangeLabel, parseReportRange, validateCustomRange, type ReportRange } from "@/lib/reportRange"
import {
  TREND_ROW_LIMIT,
  fetchAppointmentSummary,
  fetchCompletionSummary,
  fetchEnrollmentSummary,
  fetchTaskSummary,
  type DateRange,
} from "@/lib/reports"

const APPOINTMENT_COLORS: Record<string, string> = {
  scheduled: "var(--chart-2)",
  completed: "var(--chart-4)",
  missed: "var(--destructive)",
  cancelled: "var(--muted-foreground)",
}
const STATUS_COLORS: Record<string, string> = {
  pending: "var(--chart-2)",
  in_progress: "var(--chart-1)",
  completed: "var(--chart-4)",
  cancelled: "var(--muted-foreground)",
}
const PRIORITY_COLORS: Record<string, string> = {
  low: "var(--chart-2)",
  medium: "var(--chart-1)",
  high: "var(--chart-3)",
  urgent: "var(--destructive)",
}

const Total = ({ value, label }: { value: number; label: string }) => (
  <p className="mb-3 flex items-baseline gap-2">
    <span className="text-3xl font-semibold tracking-tight">{value.toLocaleString()}</span>
    <span className="text-sm text-muted-foreground">{label}</span>
  </p>
)

const Note = ({ children }: { children: ReactNode }) => (
  <p className="mt-3 text-xs text-muted-foreground">{children}</p>
)

/** Each section loads on its own, keyed by the period, so one failure never hides the others. */
function AppointmentSection({ range }: { range: DateRange }) {
  const [attempt, setAttempt] = useState(0)
  const state = useAsyncResult(`appointments:${range.start}:${range.end}:${attempt}`, () => fetchAppointmentSummary(range))
  return (
    <ReportCard
      title="Appointments"
      description="Appointments scheduled for a date in the period, by their current status"
      state={state}
      onRetry={() => setAttempt((n) => n + 1)}
    >
      {(d) => (
        <>
          <Total value={d.total} label={d.total === 1 ? "appointment" : "appointments"} />
          <StatusBreakdown
            noun="appointments"
            total={d.total}
            items={APPOINTMENT_STATUSES.map((s) => ({ key: s, count: d.counts[s] ?? 0, color: APPOINTMENT_COLORS[s] }))}
          />
          <Note>Uses the appointment date, not when the appointment was booked. Past-due scheduled appointments stay in "Scheduled".</Note>
        </>
      )}
    </ReportCard>
  )
}

function TaskSection({ range }: { range: DateRange }) {
  const [attempt, setAttempt] = useState(0)
  const state = useAsyncResult(`tasks:${range.start}:${range.end}:${attempt}`, () => fetchTaskSummary(range))
  return (
    <ReportCard
      title="Tasks created"
      description="Tasks created in the period, by their status and priority today"
      state={state}
      onRetry={() => setAttempt((n) => n + 1)}
    >
      {(d) => (
        <div className="flex flex-col gap-5">
          <div>
            <Total value={d.total} label={d.total === 1 ? "task created" : "tasks created"} />
            <h3 className="mb-2 text-sm font-medium">Current status</h3>
            <StatusBreakdown
              noun="tasks"
              total={d.total}
              items={TASK_STATUSES.map((s) => ({ key: s, count: d.byStatus[s] ?? 0, color: STATUS_COLORS[s] }))}
            />
          </div>
          {d.total > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-medium">Priority</h3>
              <StatusBreakdown
                noun="tasks"
                total={d.total}
                items={TASK_PRIORITIES.map((p) => ({ key: p, count: d.byPriority[p] ?? 0, color: PRIORITY_COLORS[p] }))}
              />
            </div>
          )}
          <Note>
            Statuses and priorities are as they are now for tasks created in this period. They are not what they were at the time.
          </Note>
        </div>
      )}
    </ReportCard>
  )
}

function CompletionSection({ range }: { range: DateRange }) {
  const [attempt, setAttempt] = useState(0)
  const state = useAsyncResult(`completions:${range.start}:${range.end}:${attempt}`, () => fetchCompletionSummary(range))
  const label = formatRangeLabel(range.start, range.end)
  return (
    <ReportCard
      title="Tasks completed"
      description={`Tasks whose recorded completion date falls between ${label} (Manila time)`}
      state={state}
      onRetry={() => setAttempt((n) => n + 1)}
    >
      {(d) => {
        const predates = d.earliestRecorded === null || range.start < d.earliestRecorded
        return (
          <>
            <Total value={d.total} label={d.total === 1 ? "task completed" : "tasks completed"} />
            {d.trend === null ? (
              <p className="py-4 text-sm text-muted-foreground">
                Too many completions to chart (over {TREND_ROW_LIMIT.toLocaleString()}). Choose a shorter period.
              </p>
            ) : d.total === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">No completed tasks with a recorded completion date in this period.</p>
            ) : (
              <TrendChart trend={d.trend} name="Completed" color="var(--chart-4)" />
            )}
            <Note>
              Completion dates are recorded only for tasks completed after completion tracking was introduced. Earlier completed tasks
              have no date, so this is not a full history.
              {d.earliestRecorded === null
                ? " No completion dates have been recorded yet."
                : predates
                  ? ` The earliest recorded completion is ${formatPlainDate(d.earliestRecorded)}, so part or all of this period is not covered.`
                  : ` The earliest recorded completion is ${formatPlainDate(d.earliestRecorded)}.`}
              {d.undated > 0 &&
                ` ${d.undated.toLocaleString()} completed ${d.undated === 1 ? "task has" : "tasks have"} no completion date and ${d.undated === 1 ? "is" : "are"} not counted.`}
            </Note>
          </>
        )
      }}
    </ReportCard>
  )
}

function EnrollmentSection({ range }: { range: DateRange }) {
  const [attempt, setAttempt] = useState(0)
  const state = useAsyncResult(`enrollment:${range.start}:${range.end}:${attempt}`, () => fetchEnrollmentSummary(range))
  return (
    <ReportCard
      title="Patient enrollment"
      description="Patients whose enrollment date falls in the period, whatever their current status"
      state={state}
      onRetry={() => setAttempt((n) => n + 1)}
    >
      {(d) => (
        <>
          <Total value={d.total} label={d.total === 1 ? "patient enrolled" : "patients enrolled"} />
          {d.trend === null ? (
            <p className="py-4 text-sm text-muted-foreground">
              Too many enrollments to chart (over {TREND_ROW_LIMIT.toLocaleString()}). Choose a shorter period.
            </p>
          ) : d.total === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No patients enrolled in this period.</p>
          ) : (
            <TrendChart trend={d.trend} name="Enrolled" color="var(--chart-2)" />
          )}
          <Note>
            Uses each patient's enrollment date, which can be set to an earlier day at registration. Includes active, inactive and
            discharged patients. No patient details are shown.
          </Note>
        </>
      )}
    </ReportCard>
  )
}

/** Owner/manager only: the route is wrapped in ProtectedRoute, and RLS limits the data regardless. */
export default function Reports() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [rangeError, setRangeError] = useState<string | null>(null)
  // The URL is the only source of truth for the period; invalid values fall back to the default.
  const range: ReportRange = parseReportRange(searchParams)

  function update(change: (next: URLSearchParams) => void) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        change(next)
        return next
      },
      { replace: true }
    )
  }

  function onPreset(value: string) {
    setRangeError(null)
    update((next) => {
      if (value === "custom") {
        next.delete("range")
        next.set("start", range.start)
        next.set("end", range.end)
      } else {
        next.delete("start")
        next.delete("end")
        next.set("range", value)
      }
    })
  }

  function onCustom(start: string, end: string) {
    const problem = validateCustomRange(start, end)
    setRangeError(problem)
    if (problem) return // keep the last valid period in force
    update((next) => {
      next.delete("range")
      next.set("start", start)
      next.set("end", end)
    })
  }

  const dates: DateRange = { start: range.start, end: range.end }
  return (
    <>
      <PageHeader title="Reports" description="Operational summaries for a chosen period, in Manila time." />
      <PeriodSelector range={range} error={rangeError} onPreset={onPreset} onCustom={onCustom} />
      <div className="grid gap-4 lg:grid-cols-2">
        <AppointmentSection range={dates} />
        <TaskSection range={dates} />
        <CompletionSection range={dates} />
        <EnrollmentSection range={dates} />
      </div>
    </>
  )
}
