import { manilaDateKey } from "@/lib/appointmentActivity"
import { APPOINTMENT_STATUSES, manilaDayStart } from "@/lib/appointments"
import { count, head } from "@/lib/dashboardMetrics"
import { buildTrend, type Granularity, type TrendPoint } from "@/lib/reportRange"
import { supabase } from "@/lib/supabase"
import { TASK_PRIORITIES, TASK_STATUSES } from "@/lib/tasks"

/**
 * Report queries. Every one runs under the signed-in user's RLS (the page itself is management-only).
 * Counts are head-only requests. A trend needs the dates themselves, so it selects only the one date
 * column, pages through every row, and is skipped (never truncated) above TREND_ROW_LIMIT rows.
 */

export interface DateRange {
  /** Manila calendar dates, YYYY-MM-DD, inclusive. */
  start: string
  end: string
}

const PAGE_SIZE = 1000 // PostgREST default max rows per request
export const TREND_ROW_LIMIT = 10_000

/** [midnight of start, midnight after end) in Manila time, as ISO instants, for timestamptz columns. */
const bounds = (r: DateRange) => ({ from: manilaDayStart(r.start), to: manilaDayStart(r.end, 1) })

export const percent = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0)

export interface Trend {
  granularity: Granularity
  points: TrendPoint[]
}

type Page = PromiseLike<{ data: Record<string, string | null>[] | null; error: { message: string } | null }>

/** Every value of one date column, paged. Returns null when there are too many rows to chart. */
async function collect(total: number, column: string, page: (from: number, to: number) => Page): Promise<string[] | null> {
  if (total > TREND_ROW_LIMIT) return null
  const values: string[] = []
  for (let from = 0; from < total; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1)
    if (error) throw new Error(error.message)
    for (const row of data ?? []) {
      const value = row[column]
      if (value) values.push(value)
    }
    if (!data || data.length < PAGE_SIZE) break
  }
  return values
}

// ---------- A. Appointments (appointment_date) ----------

export interface CountBreakdown {
  total: number
  counts: Record<string, number>
}

/** Appointments whose appointment_date falls in the range, by status. Nothing is changed or inferred. */
export async function fetchAppointmentSummary(range: DateRange): Promise<CountBreakdown> {
  const { from, to } = bounds(range)
  const results = await Promise.all(
    APPOINTMENT_STATUSES.map((status) =>
      count(
        supabase
          .from("appointments")
          .select("id", head)
          .eq("status", status)
          .gte("appointment_date", from)
          .lt("appointment_date", to)
      )
    )
  )
  const counts = Object.fromEntries(APPOINTMENT_STATUSES.map((s, i) => [s, results[i]]))
  return { counts, total: results.reduce((a, b) => a + b, 0) }
}

// ---------- B. Tasks created (created_at) ----------

export interface TaskSummary {
  total: number
  /** Current status of the tasks created in the period (not a historical snapshot). */
  byStatus: Record<string, number>
  /** Current priority of the tasks created in the period. */
  byPriority: Record<string, number>
}

export async function fetchTaskSummary(range: DateRange): Promise<TaskSummary> {
  const { from, to } = bounds(range)
  const created = () => supabase.from("tasks").select("id", head).gte("created_at", from).lt("created_at", to)

  const [statuses, priorities] = await Promise.all([
    Promise.all(TASK_STATUSES.map((s) => count(created().eq("status", s)))),
    Promise.all(TASK_PRIORITIES.map((p) => count(created().eq("priority", p)))),
  ])
  return {
    // status is a required column limited by a check constraint, so the four counts add up to every task.
    total: statuses.reduce((a, b) => a + b, 0),
    byStatus: Object.fromEntries(TASK_STATUSES.map((s, i) => [s, statuses[i]])),
    byPriority: Object.fromEntries(TASK_PRIORITIES.map((p, i) => [p, priorities[i]])),
  }
}

// ---------- C. Task completions (completed_at) ----------

export interface CompletionSummary {
  /** Tasks currently completed whose completed_at falls in the range. */
  total: number
  /** null when there are too many to chart. */
  trend: Trend | null
  /** Completed tasks with no completed_at (finished before tracking): not dated, not counted. */
  undated: number
  /** Manila date of the earliest recorded completion visible to the user, or null if none. */
  earliestRecorded: string | null
}

export async function fetchCompletionSummary(range: DateRange): Promise<CompletionSummary> {
  const { from, to } = bounds(range)
  const completed = () => supabase.from("tasks").select("id", head).eq("status", "completed")

  const [total, undated, earliest] = await Promise.all([
    count(completed().gte("completed_at", from).lt("completed_at", to)),
    count(completed().is("completed_at", null)),
    supabase
      .from("tasks")
      .select("completed_at")
      .not("completed_at", "is", null)
      .order("completed_at", { ascending: true })
      .limit(1),
  ])
  if (earliest.error) throw new Error(earliest.error.message)
  const first = earliest.data?.[0]?.completed_at as string | undefined

  const instants = await collect(total, "completed_at", (a, b) =>
    supabase
      .from("tasks")
      .select("completed_at")
      .eq("status", "completed")
      .gte("completed_at", from)
      .lt("completed_at", to)
      .order("id")
      .range(a, b)
  )
  // Group by the Manila calendar day of each completion, not the UTC day.
  const trend = instants && { ...buildTrend(range.start, range.end, instants.map((i) => manilaDateKey(new Date(i)))) }

  return { total, trend, undated, earliestRecorded: first ? manilaDateKey(new Date(first)) : null }
}

// ---------- D. Patient enrollment (enrollment_date) ----------

export interface EnrollmentSummary {
  total: number
  trend: Trend | null
}

/**
 * Every patient whose enrollment_date (a plain calendar date, no time zone) is in the range,
 * whatever their current status (active, inactive or discharged). enrollment_date is the
 * enrollment fact (register_patient sets it, and it can be back-dated); created_at only says
 * when the row was inserted.
 */
export async function fetchEnrollmentSummary(range: DateRange): Promise<EnrollmentSummary> {
  const enrolled = () =>
    supabase
      .from("patients")
      .select("id", head)
      .gte("enrollment_date", range.start)
      .lte("enrollment_date", range.end)

  const total = await count(enrolled())
  const days = await collect(total, "enrollment_date", (a, b) =>
    supabase
      .from("patients")
      .select("enrollment_date")
      .gte("enrollment_date", range.start)
      .lte("enrollment_date", range.end)
      .order("id")
      .range(a, b)
  )
  return { total, trend: days && buildTrend(range.start, range.end, days) }
}
