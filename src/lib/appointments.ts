import { isValidPlainDate, todayDateKey } from "@/lib/datetime"
import { buildSearchFilters, one } from "@/lib/patients"
import { supabase } from "@/lib/supabase"

export const APPOINTMENTS_PAGE_SIZE = 25
const MAX_TYPE_LENGTH = 100

/** Values allowed by the appointments_status_check constraint. */
export const APPOINTMENT_STATUSES = ["scheduled", "completed", "missed", "cancelled"] as const

/**
 * Dashboard shortcuts, carried in the URL as ?attention=...
 *  - past-due:   status scheduled and the time has passed
 *  - unassigned: status scheduled, in the future, no assigned employee
 *  - today:      the Manila calendar day, any status (narrow it with the status filter)
 * "unassigned" is management-only: an employee's RLS view only holds their own appointments.
 */
export const APPOINTMENT_ATTENTION = [
  { value: "past-due", label: "Past due (still scheduled)", management: false },
  { value: "unassigned", label: "Unassigned upcoming", management: true },
  { value: "today", label: "Today (any status)", management: false },
] as const

/** An attention filter from the URL; unsupported or not allowed for the role is ignored. */
export function parseAppointmentAttention(raw: string | null, isManagement: boolean): string {
  const found = APPOINTMENT_ATTENTION.find((o) => o.value === raw)
  return found && (isManagement || !found.management) ? found.value : ""
}

export interface AppointmentRow {
  id: string
  type: string | null
  date: string | null
  status: string
  /** null when the patient record isn't readable under RLS. */
  patient: { id: string; code: string; name: string } | null
  /** null when unassigned or the employee's profile isn't readable. */
  employeeName: string | null
  /** True when an employee is assigned but their profile name isn't readable. */
  employeeUnknown: boolean
}

export interface AppointmentListParams {
  /** Zero-based page index. */
  page: number
  status: string
  /** Manila calendar dates, YYYY-MM-DD or "". Inclusive on both ends. */
  dateFrom: string
  dateTo: string
  /** Patient name or code. */
  search: string
  /** Free-text, case-insensitive substring of appointment_type. */
  type: string
  /** Management only; "" = any. */
  employeeId: string
  /** "", "past-due", "unassigned" or "today". */
  attention: string
}

export interface AppointmentListResult {
  rows: AppointmentRow[]
  total: number
  /** The page actually returned (differs from the request if it was out of range). */
  page: number
}

interface RawAppointment {
  id: string
  appointment_type: string | null
  appointment_date: string | null
  status: string
  assigned_employee_id: string | null
  patient:
    | { id: string; patient_code: string; first_name: string; last_name: string }
    | { id: string; patient_code: string; first_name: string; last_name: string }[]
    | null
  employee: { full_name: string } | { full_name: string }[] | null
}

function toRow(raw: RawAppointment): AppointmentRow {
  const patient = one(raw.patient)
  const employeeName = one(raw.employee)?.full_name ?? null
  return {
    id: raw.id,
    type: raw.appointment_type,
    date: raw.appointment_date,
    status: raw.status,
    patient: patient
      ? { id: patient.id, code: patient.patient_code, name: `${patient.first_name} ${patient.last_name}`.trim() }
      : null,
    employeeName,
    employeeUnknown: raw.assigned_employee_id !== null && employeeName === null,
  }
}

/** Midnight (Manila, UTC+8, no DST) at the start of a YYYY-MM-DD date, as an ISO instant. */
export function manilaDayStart(dateKey: string, addDays = 0): string {
  const [y, m, d] = dateKey.split("-").map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d + addDays))
  const key = utc.toISOString().slice(0, 10)
  return new Date(`${key}T00:00:00+08:00`).toISOString()
}

/**
 * One page of appointments under the signed-in user's RLS. No role or user filters are
 * added for access: owners/managers receive every appointment, employees only the ones
 * assigned to them. The employee filter is a management convenience on top of that.
 *
 * Single request: patient and employee names come from embeds (profiles via the
 * assigned_employee_id column hint). The patient embed becomes `!inner` only while
 * searching, so unsearched lists keep appointments whose patient isn't readable.
 */
export async function fetchAppointmentList(params: AppointmentListParams): Promise<AppointmentListResult> {
  const { status, dateFrom, dateTo, search, type, employeeId, attention } = params
  const searchFilters = buildSearchFilters(search)
  const typeTerm = type.trim().slice(0, MAX_TYPE_LENGTH)

  const select = [
    "id, appointment_type, appointment_date, status, assigned_employee_id",
    `patient:patients${searchFilters.length > 0 ? "!inner" : ""}(id, patient_code, first_name, last_name)`,
    "employee:profiles!assigned_employee_id(full_name)",
  ].join(", ")

  const build = (page: number) => {
    let query = supabase.from("appointments").select(select, { count: "exact" })

    if (status) query = query.eq("status", status)
    if (attention === "past-due") {
      query = query.eq("status", "scheduled").lt("appointment_date", new Date().toISOString())
    } else if (attention === "unassigned") {
      query = query.eq("status", "scheduled").gt("appointment_date", new Date().toISOString()).is("assigned_employee_id", null)
    } else if (attention === "today") {
      const today = todayDateKey()
      query = query.gte("appointment_date", manilaDayStart(today)).lt("appointment_date", manilaDayStart(today, 1))
    }
    if (isValidPlainDate(dateFrom)) query = query.gte("appointment_date", manilaDayStart(dateFrom))
    if (isValidPlainDate(dateTo)) query = query.lt("appointment_date", manilaDayStart(dateTo, 1))
    if (employeeId) query = query.eq("assigned_employee_id", employeeId)
    if (typeTerm) query = query.ilike("appointment_type", `%${typeTerm.replace(/[\\%_]/g, "\\$&")}%`)
    for (const filter of searchFilters) query = query.or(filter, { referencedTable: "patient" })

    const from = page * APPOINTMENTS_PAGE_SIZE
    return query
      .order("appointment_date", { ascending: false })
      .order("id") // tie-breaker so pages are stable
      .range(from, from + APPOINTMENTS_PAGE_SIZE - 1)
  }

  let page = params.page
  let { data, error, count } = await build(page)
  // PGRST103: requested range is past the end (e.g. the data shrank). Fall back to page 1.
  if (error?.code === "PGRST103" && page > 0) {
    page = 0
    ;({ data, error, count } = await build(page))
  }
  if (error) throw new Error(error.message)
  if (count === null) throw new Error("Appointment count unavailable")

  return { rows: ((data ?? []) as unknown as RawAppointment[]).map(toRow), total: count, page }
}
