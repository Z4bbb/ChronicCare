import { manilaDayStart } from "@/lib/appointments"
import { isValidPlainDate, todayDateKey } from "@/lib/datetime"
import { buildSearchFilters, one } from "@/lib/patients"
import { supabase } from "@/lib/supabase"

export const TASKS_PAGE_SIZE = 25
const MAX_SEARCH_LENGTH = 100

/** Values allowed by the tasks_status_check / tasks_priority_check constraints. */
export const TASK_STATUSES = ["pending", "in_progress", "completed", "cancelled"] as const
export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const
/** Statuses that still need work. */
export const OPEN_TASK_STATUSES = ["pending", "in_progress"] as const

/** Due-date shortcuts. "overdue", "today" and "upcoming" only consider open tasks. */
export const TASK_DUE_FILTERS = [
  { value: "overdue", label: "Overdue" },
  { value: "today", label: "Due today" },
  { value: "upcoming", label: "Upcoming" },
  { value: "none", label: "No due date" },
] as const

/** A due filter from the URL; anything unsupported is ignored. */
export function parseTaskDue(raw: string | null): string {
  return TASK_DUE_FILTERS.some((o) => o.value === raw) ? (raw as string) : ""
}

export type TaskDueState = "overdue" | "upcoming" | "no_due_date" | "completed" | "cancelled"

/** How a task should be presented: closed tasks by status, open ones by their due date. */
export function taskDueState(status: string, dueIso: string | null, now: Date = new Date()): TaskDueState {
  if (status === "completed") return "completed"
  if (status === "cancelled") return "cancelled"
  if (!dueIso) return "no_due_date"
  const due = new Date(dueIso).getTime()
  if (Number.isNaN(due)) return "no_due_date"
  return due < now.getTime() ? "overdue" : "upcoming"
}

export interface TaskRow {
  id: string
  title: string
  description: string | null
  priority: string
  status: string
  /** timestamptz ISO string */
  dueDate: string | null
  /** null when there is no patient or the record isn't readable under RLS. */
  patient: { id: string; code: string; name: string } | null
  /** null when unassigned or the employee's profile isn't readable. */
  assigneeName: string | null
  /** True when someone is assigned but their profile name isn't readable. */
  assigneeUnknown: boolean
}

export interface TaskListParams {
  /** Zero-based page index. */
  page: number
  status: string
  priority: string
  /** "", "overdue", "upcoming" or "none". */
  due: string
  /** Manila calendar dates, YYYY-MM-DD or "". Inclusive on both ends. */
  dateFrom: string
  dateTo: string
  /** Task title or description. */
  search: string
  /** Patient name or code. */
  patient: string
  /** Management only; "" = any. */
  employeeId: string
}

export interface TaskListResult {
  rows: TaskRow[]
  total: number
  /** The page actually returned (differs from the request if it was out of range). */
  page: number
}

interface RawPatient {
  id: string
  patient_code: string
  first_name: string
  last_name: string
}

interface RawTask {
  id: string
  title: string
  description: string | null
  priority: string
  status: string
  due_date: string | null
  assigned_to: string | null
  patient: RawPatient | RawPatient[] | null
  assignee: { full_name: string } | { full_name: string }[] | null
}

function toRow(raw: RawTask): TaskRow {
  const patient = one(raw.patient)
  const assigneeName = one(raw.assignee)?.full_name ?? null
  return {
    id: raw.id,
    title: raw.title,
    description: raw.description,
    priority: raw.priority,
    status: raw.status,
    dueDate: raw.due_date,
    patient: patient
      ? { id: patient.id, code: patient.patient_code, name: `${patient.first_name} ${patient.last_name}`.trim() }
      : null,
    assigneeName,
    assigneeUnknown: raw.assigned_to !== null && assigneeName === null,
  }
}

/** One `or=(title..., description...)` filter per word; every word must match the title or the description. */
function buildTextFilters(search: string): string[] {
  return search
    .trim()
    .slice(0, MAX_SEARCH_LENGTH)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .map((term) => {
      const likeEscaped = term.replace(/[\\%_]/g, "\\$&")
      // PostgREST quoted value: backslash and double quote must be backslash-escaped.
      const quoted = `"%${likeEscaped.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}%"`
      return `title.ilike.${quoted},description.ilike.${quoted}`
    })
}

/**
 * One page of tasks under the signed-in user's RLS. No role or user filters are added for
 * access: owners/managers receive every task, employees only the ones assigned to them. The
 * employee filter is a management convenience on top of that.
 *
 * Single request. assigned_to is the explicit profile hint (tasks also has created_by ->
 * profiles). The patient embed becomes `!inner` only while filtering by patient, so
 * unfiltered lists keep tasks with no (or an unreadable) patient.
 *
 * Order: earliest due date first, tasks without a due date last.
 */
export async function fetchTaskList(params: TaskListParams): Promise<TaskListResult> {
  const { status, priority, due, dateFrom, dateTo, search, patient, employeeId } = params
  const patientFilters = buildSearchFilters(patient)
  const textFilters = buildTextFilters(search)

  const select = [
    "id, title, description, priority, status, due_date, assigned_to",
    `patient:patients${patientFilters.length > 0 ? "!inner" : ""}(id, patient_code, first_name, last_name)`,
    "assignee:profiles!assigned_to(full_name)",
  ].join(", ")

  const build = (page: number) => {
    let query = supabase.from("tasks").select(select, { count: "exact" })
    const nowIso = new Date().toISOString()

    if (status) query = query.eq("status", status)
    if (priority) query = query.eq("priority", priority)
    if (due === "overdue") query = query.in("status", [...OPEN_TASK_STATUSES]).lt("due_date", nowIso)
    else if (due === "today") {
      // Today is the Manila calendar day, not the browser's.
      const today = todayDateKey()
      query = query
        .in("status", [...OPEN_TASK_STATUSES])
        .gte("due_date", manilaDayStart(today))
        .lt("due_date", manilaDayStart(today, 1))
    } else if (due === "upcoming") query = query.in("status", [...OPEN_TASK_STATUSES]).gte("due_date", nowIso)
    else if (due === "none") query = query.is("due_date", null)
    if (isValidPlainDate(dateFrom)) query = query.gte("due_date", manilaDayStart(dateFrom))
    if (isValidPlainDate(dateTo)) query = query.lt("due_date", manilaDayStart(dateTo, 1))
    if (employeeId) query = query.eq("assigned_to", employeeId)
    for (const filter of textFilters) query = query.or(filter)
    for (const filter of patientFilters) query = query.or(filter, { referencedTable: "patient" })

    const from = page * TASKS_PAGE_SIZE
    return query
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("id") // tie-breaker so pages are stable
      .range(from, from + TASKS_PAGE_SIZE - 1)
  }

  let page = params.page
  let { data, error, count } = await build(page)
  // PGRST103: requested range is past the end (e.g. the data shrank). Fall back to page 1.
  if (error?.code === "PGRST103" && page > 0) {
    page = 0
    ;({ data, error, count } = await build(page))
  }
  if (error) throw new Error(error.message)
  if (count === null) throw new Error("Task count unavailable")

  return { rows: ((data ?? []) as unknown as RawTask[]).map(toRow), total: count, page }
}
