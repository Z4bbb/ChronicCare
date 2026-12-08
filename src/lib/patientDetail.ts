import { one } from "@/lib/patients"
import { supabase } from "@/lib/supabase"

export const HISTORY_PAGE_SIZE = 10

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---------- Patient (overview, conditions, active coordinators) ----------

export interface PatientCondition {
  id: string
  name: string
  description: string | null
}

export interface PatientCoordinator {
  assignmentId: string
  /** The coordinator's profile id (patient_assignments.employee_id). */
  employeeId: string
  assignedAt: string | null
  /** null when the assignment is visible but the coordinator's profile isn't readable under RLS. */
  name: string | null
}

export interface PatientDetail {
  id: string
  patientCode: string
  firstName: string
  lastName: string
  status: string
  dateOfBirth: string | null
  contactNumber: string | null
  email: string | null
  enrollmentDate: string | null
  notes: string | null
  conditions: PatientCondition[]
  coordinators: PatientCoordinator[]
}

interface RawCondition {
  id: string
  condition_name: string
  description: string | null
}

interface RawPatient {
  id: string
  patient_code: string
  first_name: string
  last_name: string
  status: string
  date_of_birth: string | null
  contact_number: string | null
  email: string | null
  enrollment_date: string | null
  notes: string | null
  patient_conditions: { conditions: RawCondition | RawCondition[] | null }[] | null
  patient_assignments:
    | {
        id: string
        employee_id: string
        assigned_at: string | null
        employee: { full_name: string } | { full_name: string }[] | null
      }[]
    | null
}

/**
 * The patient, or null when no such row is visible. RLS makes "doesn't exist" and
 * "not yours" indistinguishable, which is intended. A real failure throws.
 *
 * One request: conditions via patient_conditions -> conditions, and ACTIVE assignments
 * with the coordinator via the employee_id column hint (patient_assignments has two FKs
 * to profiles). The embedded-resource filter keeps the patient when nothing is active.
 */
export async function fetchPatient(id: string): Promise<PatientDetail | null> {
  if (!UUID.test(id)) return null // would otherwise surface as a Postgres uuid-syntax error

  const { data, error } = await supabase
    .from("patients")
    .select(
      "id, patient_code, first_name, last_name, status, date_of_birth, contact_number, email, enrollment_date, notes, " +
        "patient_conditions(conditions(id, condition_name, description)), " +
        "patient_assignments(id, employee_id, assigned_at, employee:profiles!employee_id(full_name))"
    )
    .eq("id", id)
    // An active assignment is status = 'active' AND ended_at IS NULL (same rule as the database's unique index).
    .eq("patient_assignments.status", "active")
    .is("patient_assignments.ended_at", null)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null

  const row = data as unknown as RawPatient
  return {
    id: row.id,
    patientCode: row.patient_code,
    firstName: row.first_name,
    lastName: row.last_name,
    status: row.status,
    dateOfBirth: row.date_of_birth,
    contactNumber: row.contact_number,
    email: row.email,
    enrollmentDate: row.enrollment_date,
    notes: row.notes,
    conditions: (row.patient_conditions ?? [])
      .map((pc) => one(pc.conditions))
      .filter((c): c is RawCondition => c !== null)
      .map((c) => ({ id: c.id, name: c.condition_name, description: c.description }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    coordinators: (row.patient_assignments ?? []).map((a) => ({
      assignmentId: a.id,
      employeeId: a.employee_id,
      assignedAt: a.assigned_at,
      name: one(a.employee)?.full_name ?? null,
    })),
  }
}

// ---------- Coordinator change ----------

/** Carries a message that is safe to show to the user. */
export class CoordinatorChangeError extends Error {}

const COORDINATOR_UNAVAILABLE =
  "The selected care coordinator is no longer available. Please choose another coordinator."

function describeCoordinatorError(error: { message: string; code?: string }, assigning: boolean): string {
  switch (error.code) {
    case "28000":
      return "Your session has expired. Please sign in again."
    case "42501":
      return "You don't have permission to change care coordinators."
    case "22023":
      return assigning ? COORDINATOR_UNAVAILABLE : "The request wasn't valid. Reload the page and try again."
    case "P0002":
      return "This patient no longer exists or you don't have access to it."
    case "23505":
      return "The coordinator was changed by someone else. Reload the page and try again."
    case "PGRST202":
      return "Changing coordinators isn't available right now. Contact your administrator."
    default:
      return /failed to fetch|network/i.test(error.message)
        ? "Unable to reach the server. Check your connection and try again."
        : "We couldn't change the care coordinator. Please try again."
  }
}

/**
 * Assigns, replaces or (employeeId = null) removes the patient's active coordinator through
 * the reassign_patient_coordinator RPC. The database ends the previous assignment, creates
 * the new one and writes the activity log in a single call. Throws CoordinatorChangeError.
 */
export async function reassignCoordinator(patientId: string, employeeId: string | null): Promise<void> {
  const { error } = await supabase.rpc("reassign_patient_coordinator", {
    p_patient_id: patientId,
    p_employee_id: employeeId,
  })
  if (error) throw new CoordinatorChangeError(describeCoordinatorError(error, employeeId !== null))
}

// ---------- Paged history sections ----------

export interface HistoryPage<T> {
  rows: T[]
  total: number
  /** The page actually returned (differs from the request if it was out of range). */
  page: number
}

type PagedResponse = PromiseLike<{
  data: unknown
  error: { message: string; code?: string } | null
  count: number | null
}>

async function runPaged<Raw, T>(
  build: (from: number, to: number) => PagedResponse,
  page: number,
  map: (raw: Raw) => T
): Promise<HistoryPage<T>> {
  const run = (p: number) => build(p * HISTORY_PAGE_SIZE, p * HISTORY_PAGE_SIZE + HISTORY_PAGE_SIZE - 1)
  let current = page
  let res = await run(current)
  // PGRST103: range is past the end (the history shrank). Fall back to the first page.
  if (res.error?.code === "PGRST103" && current > 0) {
    current = 0
    res = await run(current)
  }
  if (res.error) throw new Error(res.error.message)
  if (res.count === null) throw new Error("Count unavailable")
  return { rows: ((res.data ?? []) as Raw[]).map(map), total: res.count, page: current }
}

type NameEmbed = { full_name: string } | { full_name: string }[] | null

// ---------- Appointments ----------

export interface AppointmentItem {
  id: string
  type: string | null
  date: string | null
  status: string
  notes: string | null
  employeeName: string | null
}

interface RawAppointment {
  id: string
  appointment_type: string | null
  appointment_date: string | null
  status: string
  notes: string | null
  employee: NameEmbed
}

/** Newest first. RLS: employees only receive appointments where assigned_employee_id is theirs. */
export function fetchAppointments(patientId: string, page: number) {
  return runPaged<RawAppointment, AppointmentItem>(
    (from, to) =>
      supabase
        .from("appointments")
        .select(
          "id, appointment_type, appointment_date, status, notes, employee:profiles!assigned_employee_id(full_name)",
          { count: "exact" }
        )
        .eq("patient_id", patientId)
        .order("appointment_date", { ascending: false, nullsFirst: false })
        .order("id")
        .range(from, to),
    page,
    (r) => ({
      id: r.id,
      type: r.appointment_type,
      date: r.appointment_date,
      status: r.status,
      notes: r.notes,
      employeeName: one(r.employee)?.full_name ?? null,
    })
  )
}

// ---------- Tasks ----------

export interface TaskItem {
  id: string
  title: string
  description: string | null
  status: string
  priority: string
  dueDate: string | null
  completedAt: string | null
  assigneeName: string | null
}

interface RawTask {
  id: string
  title: string
  description: string | null
  status: string
  priority: string
  due_date: string | null
  completed_at: string | null
  assignee: NameEmbed
}

/**
 * Latest due date first, tasks without a due date last, then newest created.
 * RLS: employees only receive tasks where assigned_to is theirs.
 * assigned_to is the explicit profile hint (tasks also has created_by -> profiles).
 */
export function fetchTasks(patientId: string, page: number) {
  return runPaged<RawTask, TaskItem>(
    (from, to) =>
      supabase
        .from("tasks")
        .select(
          "id, title, description, status, priority, due_date, completed_at, assignee:profiles!assigned_to(full_name)",
          { count: "exact" }
        )
        .eq("patient_id", patientId)
        .order("due_date", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    page,
    (r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      status: r.status,
      priority: r.priority,
      dueDate: r.due_date,
      completedAt: r.completed_at,
      assigneeName: one(r.assignee)?.full_name ?? null,
    })
  )
}

// ---------- Activity ----------

export interface ActivityEntry {
  id: string
  activityType: string
  description: string | null
  createdAt: string | null
  actorName: string | null
}

interface RawActivity {
  id: string
  activity_type: string
  description: string | null
  created_at: string | null
  actor: NameEmbed
}

/** Newest first, entries without a timestamp last. RLS decides which logs each role receives. */
export function fetchActivity(patientId: string, page: number) {
  return runPaged<RawActivity, ActivityEntry>(
    (from, to) =>
      supabase
        .from("activity_logs")
        .select("id, activity_type, description, created_at, actor:profiles!performed_by(full_name)", {
          count: "exact",
        })
        .eq("patient_id", patientId)
        .order("created_at", { ascending: false, nullsFirst: false })
        .order("id")
        .range(from, to),
    page,
    (r) => ({
      id: r.id,
      activityType: r.activity_type,
      description: r.description,
      createdAt: r.created_at,
      actorName: one(r.actor)?.full_name ?? null,
    })
  )
}
