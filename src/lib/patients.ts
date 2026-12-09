import { supabase } from "@/lib/supabase"

export const PATIENTS_PAGE_SIZE = 25
const MAX_SEARCH_TERMS = 5
const MAX_SEARCH_LENGTH = 100

/** Coordinator filter value meaning "no active coordinator" (carried in the URL as ?coordinator=none). */
export const NO_COORDINATOR = "none"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A coordinator filter from the URL: "none" or an id; anything else is ignored. */
export function parseCoordinatorParam(raw: string | null): string {
  return raw === NO_COORDINATOR || (raw !== null && UUID.test(raw)) ? raw : ""
}

/** Status values verified in the database. Add more only once they are observed there. */
export const PATIENT_STATUSES = ["active"] as const

export interface PatientConditionTag {
  id: string
  name: string
}

export interface PatientRow {
  id: string
  patientCode: string
  firstName: string
  lastName: string
  contactNumber: string | null
  status: string
  conditions: PatientConditionTag[]
  /** Names of the coordinator(s) on ACTIVE assignments. Empty = unassigned. */
  coordinators: string[]
  /** True when an active assignment exists but the coordinator's profile isn't readable. */
  coordinatorUnknown: boolean
}

export interface PatientDirectoryParams {
  /** Zero-based page index. */
  page: number
  search: string
  status: string
  conditionId: string
  coordinatorId: string
}

export interface PatientDirectoryResult {
  rows: PatientRow[]
  total: number
  /** The page actually returned (differs from the request if it was out of range). */
  page: number
}

export interface Option {
  id: string
  label: string
}

// PostgREST returns a to-one embed as an object; normalise defensively (see recentActivity.ts).
export function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

/**
 * Turns user input into one `or=(...)` filter per word. Each word must match the
 * first name, last name or patient code (case-insensitive substring), so
 * "john smi" finds John Smith.
 *
 * Safety: LIKE wildcards in the input are escaped so they match literally, then the
 * value is double-quoted for PostgREST so commas, parentheses and dots can't alter
 * the filter structure.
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
      // PostgREST quoted value: backslash and double quote must be backslash-escaped.
      const inner = likeEscaped.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
      const quoted = `"%${inner}%"`
      return `first_name.ilike.${quoted},last_name.ilike.${quoted},patient_code.ilike.${quoted}`
    })
}

interface RawCondition {
  id: string
  condition_name: string
}

interface RawPatient {
  id: string
  patient_code: string
  first_name: string
  last_name: string
  contact_number: string | null
  status: string
  patient_conditions: { conditions: RawCondition | RawCondition[] | null }[] | null
  patient_assignments:
    | { employee: { full_name: string } | { full_name: string }[] | null }[]
    | null
}

function toPatientRow(row: RawPatient): PatientRow {
  const conditions = (row.patient_conditions ?? [])
    .map((pc) => one(pc.conditions))
    .filter((c): c is RawCondition => c !== null)
    .map((c) => ({ id: c.id, name: c.condition_name }))
    .sort((a, b) => a.name.localeCompare(b.name))

  const assignments = row.patient_assignments ?? []
  const names = assignments
    .map((a) => one(a.employee)?.full_name)
    .filter((n): n is string => !!n)

  return {
    id: row.id,
    patientCode: row.patient_code,
    firstName: row.first_name,
    lastName: row.last_name,
    contactNumber: row.contact_number,
    status: row.status,
    conditions,
    coordinators: names,
    coordinatorUnknown: assignments.length > names.length,
  }
}

/**
 * One page of patients under the signed-in user's RLS (no role or user filters are
 * added here: owner/manager see all patients, an employee only assigned ones).
 *
 * Single request, no N+1. Embeds:
 *  - patient_conditions -> conditions (RLS: employees only see mappings of assigned patients)
 *  - patient_assignments (filtered to status = active) -> profiles via the employee_id
 *    column hint. patient_assignments has two FKs to profiles, so the hint is required.
 *    The embedded-resource filter leaves the patient in place when it has no active assignment.
 *
 * Condition/coordinator filtering needs an `!inner` embed, which would also narrow the
 * embedded rows. So the filter uses its own aliased copy of the relationship, and the
 * display embeds stay complete.
 */
export async function fetchPatientDirectory(params: PatientDirectoryParams): Promise<PatientDirectoryResult> {
  const { search, status, conditionId, coordinatorId } = params
  const noCoordinator = coordinatorId === NO_COORDINATOR

  const select = [
    "id, patient_code, first_name, last_name, contact_number, status",
    "patient_conditions(conditions(id, condition_name))",
    "patient_assignments(id, employee:profiles!employee_id(full_name))",
    conditionId && "condition_filter:patient_conditions!inner(condition_id)",
    coordinatorId && !noCoordinator && "coordinator_filter:patient_assignments!inner(employee_id, status)",
    // Left embed + "is null": keeps only patients with no matching (active, not ended) assignment.
    noCoordinator && "no_coordinator:patient_assignments!left(id)",
  ]
    .filter(Boolean)
    .join(", ")

  const build = (page: number) => {
    let query = supabase
      .from("patients")
      .select(select, { count: "exact" })
      .eq("patient_assignments.status", "active")

    for (const filter of buildSearchFilters(search)) query = query.or(filter)
    if (status) query = query.eq("status", status)
    if (conditionId) query = query.eq("condition_filter.condition_id", conditionId)
    if (noCoordinator) {
      query = query
        .eq("status", "active")
        .eq("no_coordinator.status", "active")
        .is("no_coordinator.ended_at", null)
        .is("no_coordinator", null)
    } else if (coordinatorId) {
      query = query
        .eq("coordinator_filter.status", "active")
        .eq("coordinator_filter.employee_id", coordinatorId)
    }

    const from = page * PATIENTS_PAGE_SIZE
    return query
      .order("last_name")
      .order("first_name")
      .order("id") // tie-breaker so pages are stable
      .range(from, from + PATIENTS_PAGE_SIZE - 1)
  }

  let page = params.page
  let { data, error, count } = await build(page)
  // PGRST103: requested range is past the end (e.g. the data shrank). Fall back to page 1.
  if (error?.code === "PGRST103" && page > 0) {
    page = 0
    ;({ data, error, count } = await build(page))
  }
  if (error) throw new Error(error.message)
  if (count === null) throw new Error("Patient count unavailable")

  const rows = ((data ?? []) as unknown as RawPatient[]).map(toPatientRow)

  return { rows, total: count, page }
}

/** Condition filter options. conditions is readable by every authenticated user. */
export async function fetchConditionOptions(): Promise<Option[]> {
  const { data, error } = await supabase.from("conditions").select("id, condition_name").order("condition_name")
  if (error) throw new Error(error.message)
  return data.map((c) => ({ id: c.id, label: c.condition_name }))
}

/**
 * Coordinator filter options: active employees. Only call as owner/manager;
 * an employee can read only their own profile under RLS.
 */
export async function fetchCoordinatorOptions(): Promise<Option[]> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name")
    .eq("role", "employee")
    .eq("is_active", true)
    .order("full_name")
  if (error) throw new Error(error.message)
  return data.map((p) => ({ id: p.id, label: p.full_name }))
}
