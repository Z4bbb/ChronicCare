import { ROLE_LABELS, isRole } from "@/auth/roles"
import { humanize } from "@/lib/datetime"
import { supabase } from "@/lib/supabase"

export const EMPLOYEES_PAGE_SIZE = 20
const MAX_SEARCH_LENGTH = 100
const MAX_SEARCH_TERMS = 5
/** Rows shown per list in the detail view; the workload counts above them are exact. */
export const DETAIL_LIST_LIMIT = 10

/** Account-status filter values. */
export const EMPLOYEE_STATUS_FILTERS = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
] as const

export const EMPLOYEE_SORTS = [
  { value: "name", label: "Name (A–Z)" },
  { value: "newest", label: "Newest first" },
] as const

export interface EmployeeRow {
  id: string
  fullName: string
  email: string | null
  /** The raw database value; anything unrecognised is shown as-is. */
  role: string
  /** null is treated as inactive, matching the database helpers (is_active = TRUE). */
  isActive: boolean
  createdAt: string | null
}

export interface EmployeeWorkload {
  activePatients: number
  pendingTasks: number
  inProgressTasks: number
  completedTasks: number
  overdueTasks: number
  upcomingAppointments: number
}

export const EMPTY_WORKLOAD: EmployeeWorkload = {
  activePatients: 0,
  pendingTasks: 0,
  inProgressTasks: 0,
  completedTasks: 0,
  overdueTasks: 0,
  upcomingAppointments: 0,
}

export const roleLabel = (role: string): string => (isRole(role) ? ROLE_LABELS[role] : humanize(role) || "Unknown role")

export const openTaskCount = (w: EmployeeWorkload) => w.pendingTasks + w.inProgressTasks

interface RawProfile {
  id: string
  full_name: string | null
  email: string | null
  role: string | null
  is_active: boolean | null
  created_at: string | null
}

const PROFILE_COLUMNS = "id, full_name, email, role, is_active, created_at"

const toRow = (r: RawProfile): EmployeeRow => ({
  id: r.id,
  fullName: r.full_name?.trim() || "Unnamed user",
  email: r.email,
  role: r.role ?? "",
  isActive: r.is_active === true,
  createdAt: r.created_at,
})

/**
 * One `or=(full_name.ilike..., email.ilike...)` filter per word: every word must match the name or the
 * email. Words are LIKE-escaped and quoted for PostgREST. Exported for tests.
 */
export function buildSearchFilters(search: string): string[] {
  return search
    .trim()
    .slice(0, MAX_SEARCH_LENGTH)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, MAX_SEARCH_TERMS)
    .map((term) => {
      const likeEscaped = term.replace(/[\\%_]/g, "\\$&")
      const quoted = `"%${likeEscaped.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}%"`
      return `full_name.ilike.${quoted},email.ilike.${quoted}`
    })
}

export interface EmployeeDirectoryParams {
  /** Zero-based page index. */
  page: number
  search: string
  role: string
  status: string
  sort: string
}

export interface EmployeeDirectoryResult {
  rows: EmployeeRow[]
  total: number
  /** The page actually returned (differs from the request if it was out of range). */
  page: number
}

/**
 * One page of profiles, filtered and sorted on the server (RLS lets owners and managers read all of
 * them). Single request; the workload summary for the page is a second, separate call.
 */
export async function fetchEmployeeDirectory(params: EmployeeDirectoryParams): Promise<EmployeeDirectoryResult> {
  const filters = buildSearchFilters(params.search)

  const build = (page: number) => {
    let query = supabase.from("profiles").select(PROFILE_COLUMNS, { count: "exact" })
    if (params.role) query = query.eq("role", params.role)
    if (params.status === "active") query = query.eq("is_active", true)
    else if (params.status === "inactive") query = query.or("is_active.is.null,is_active.eq.false")
    for (const filter of filters) query = query.or(filter)
    query =
      params.sort === "newest"
        ? query.order("created_at", { ascending: false, nullsFirst: false })
        : query.order("full_name", { ascending: true })
    const from = page * EMPLOYEES_PAGE_SIZE
    return query.order("id").range(from, from + EMPLOYEES_PAGE_SIZE - 1) // id: stable tie-breaker
  }

  let page = params.page
  let { data, error, count } = await build(page)
  // PGRST103: the requested range is past the end (the data shrank). Fall back to the first page.
  if (error?.code === "PGRST103" && page > 0) {
    page = 0
    ;({ data, error, count } = await build(page))
  }
  if (error) throw new Error(error.message)
  if (count === null) throw new Error("Employee count unavailable")
  return { rows: ((data ?? []) as unknown as RawProfile[]).map(toRow), total: count, page }
}

export interface EmployeeDirectoryPage extends EmployeeDirectoryResult {
  workloads: Map<string, EmployeeWorkload>
  /** True when the summary could not be loaded; the list itself is still valid. */
  workloadsFailed: boolean
}

/** A directory page plus its workload summary. A summary failure does not fail the directory. */
export async function fetchEmployeeDirectoryPage(params: EmployeeDirectoryParams): Promise<EmployeeDirectoryPage> {
  const result = await fetchEmployeeDirectory(params)
  try {
    const workloads = await fetchEmployeeWorkloads(result.rows.map((r) => r.id))
    return { ...result, workloads, workloadsFailed: false }
  } catch {
    return { ...result, workloads: new Map(), workloadsFailed: true }
  }
}

interface RawWorkload {
  employee_id: string
  active_patients: number
  pending_tasks: number
  in_progress_tasks: number
  completed_tasks: number
  overdue_tasks: number
  upcoming_appointments: number
}

/** Workload counts for up to 100 employees in one call; the database applies the caller's RLS. */
export async function fetchEmployeeWorkloads(ids: string[]): Promise<Map<string, EmployeeWorkload>> {
  const result = new Map<string, EmployeeWorkload>()
  if (ids.length === 0) return result
  const { data, error } = await supabase.rpc("employee_workloads", { p_employee_ids: ids.slice(0, 100) })
  if (error) throw new Error(error.message)
  for (const r of (data ?? []) as RawWorkload[]) {
    result.set(r.employee_id, {
      activePatients: r.active_patients,
      pendingTasks: r.pending_tasks,
      inProgressTasks: r.in_progress_tasks,
      completedTasks: r.completed_tasks,
      overdueTasks: r.overdue_tasks,
      upcomingAppointments: r.upcoming_appointments,
    })
  }
  return result
}

export interface AssignedPatient {
  assignmentId: string
  patientId: string
  patientCode: string
  assignedAt: string | null
}
export interface AssignedTask {
  id: string
  title: string
  status: string
  priority: string
  dueDate: string | null
}
export interface UpcomingAppointment {
  id: string
  appointmentDate: string
  appointmentType: string
  status: string
}

export interface EmployeeDetail {
  profile: EmployeeRow
  workload: EmployeeWorkload
  /** Current (active, not ended) assignments only. Past assignments are history and not listed here. */
  patients: AssignedPatient[]
  openTasks: AssignedTask[]
  upcomingAppointments: UpcomingAppointment[]
}

interface RawAssignment {
  id: string
  assigned_at: string | null
  patients: { id: string; patient_code: string } | { id: string; patient_code: string }[] | null
}
interface RawTask {
  id: string
  title: string
  status: string
  priority: string
  due_date: string | null
}
interface RawAppointment {
  id: string
  appointment_date: string
  appointment_type: string
  status: string
}

/** Everything for the detail view: five parallel requests, none of them per-row. Null = not found / no access. */
export async function fetchEmployeeDetail(id: string): Promise<EmployeeDetail | null> {
  const nowIso = new Date().toISOString()
  const [profile, workloads, patients, tasks, appointments] = await Promise.all([
    supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", id).maybeSingle(),
    fetchEmployeeWorkloads([id]),
    // Only the patient code is selected: no names, dates of birth or contact details.
    supabase
      .from("patient_assignments")
      .select("id, assigned_at, patients!inner(id, patient_code, status)")
      .eq("employee_id", id)
      .eq("status", "active")
      .or(`ended_at.is.null,ended_at.gt."${nowIso}"`)
      .eq("patients.status", "active")
      .order("assigned_at", { ascending: false })
      .limit(DETAIL_LIST_LIMIT),
    supabase
      .from("tasks")
      .select("id, title, status, priority, due_date")
      .eq("assigned_to", id)
      .in("status", ["pending", "in_progress"])
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("id")
      .limit(DETAIL_LIST_LIMIT),
    // No notes and no patient details.
    supabase
      .from("appointments")
      .select("id, appointment_date, appointment_type, status")
      .eq("assigned_employee_id", id)
      .eq("status", "scheduled")
      .gte("appointment_date", nowIso)
      .order("appointment_date", { ascending: true })
      .limit(DETAIL_LIST_LIMIT),
  ])

  if (profile.error) throw new Error(profile.error.message)
  if (!profile.data) return null
  for (const r of [patients, tasks, appointments]) if (r.error) throw new Error(r.error.message)

  const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v)
  return {
    profile: toRow(profile.data as unknown as RawProfile),
    workload: workloads.get(id) ?? EMPTY_WORKLOAD,
    patients: ((patients.data ?? []) as unknown as RawAssignment[]).flatMap((a) => {
      const p = one(a.patients)
      return p ? [{ assignmentId: a.id, patientId: p.id, patientCode: p.patient_code, assignedAt: a.assigned_at }] : []
    }),
    openTasks: ((tasks.data ?? []) as unknown as RawTask[]).map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      dueDate: t.due_date,
    })),
    upcomingAppointments: ((appointments.data ?? []) as unknown as RawAppointment[]).map((a) => ({
      id: a.id,
      appointmentDate: a.appointment_date,
      appointmentType: a.appointment_type,
      status: a.status,
    })),
  }
}

export class EmployeeAccessError extends Error {}

export interface AccessChange {
  role?: string
  isActive?: boolean
}

export interface AccessResult {
  role: string
  isActive: boolean
  /** False when the account already had these values (a repeated request). */
  changed: boolean
}

// SQLSTATEs raised on purpose by update_employee_access(); their messages are written for the user.
const USER_SAFE_CODES = new Set(["42501", "23514", "22023", "P0002", "28000"])

/** Changes an employee's role and/or active status through the owner-only database function. */
export async function updateEmployeeAccess(employeeId: string, change: AccessChange): Promise<AccessResult> {
  const { data, error } = await supabase.rpc("update_employee_access", {
    p_employee_id: employeeId,
    p_role: change.role ?? null,
    p_is_active: change.isActive ?? null,
  })
  if (error) {
    throw new EmployeeAccessError(
      error.code && USER_SAFE_CODES.has(error.code) ? error.message : "Couldn't save the change. Please try again."
    )
  }
  const r = data as { role: string; is_active: boolean; changed: boolean } | null
  if (!r) throw new EmployeeAccessError("Couldn't save the change. Please try again.")
  return { role: r.role, isActive: r.is_active, changed: r.changed }
}
