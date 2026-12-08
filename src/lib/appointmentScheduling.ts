import { isValidPlainDate, todayDateKey } from "@/lib/datetime"
import { buildSearchFilters, type Option } from "@/lib/patients"
import { supabase } from "@/lib/supabase"

export const MAX_TYPE_LENGTH = 100
export const MAX_NOTES_LENGTH = 2000
const PATIENT_OPTION_LIMIT = 20
const TYPE_SUGGESTION_SAMPLE = 200

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export interface ScheduleFormValues {
  patientId: string
  /** Employee profile id; "" = unassigned. */
  employeeId: string
  appointmentType: string
  /** Manila calendar date, YYYY-MM-DD. */
  date: string
  /** Manila wall-clock time, HH:MM (24 hour). */
  time: string
  notes: string
}

export type ScheduleField = "patientId" | "appointmentType" | "date" | "time" | "notes"
export type ScheduleErrors = Partial<Record<ScheduleField, string>>

/** The instant for a Manila date + time (UTC+8, no DST), or null if either part is invalid. */
export function manilaInstant(date: string, time: string): Date | null {
  if (!isValidPlainDate(date) || !TIME.test(time)) return null
  const instant = new Date(`${date}T${time}:00+08:00`)
  return Number.isNaN(instant.getTime()) ? null : instant
}

/** Client-side checks for instant feedback. The database function validates again. */
export function validateSchedule(values: ScheduleFormValues, now: Date = new Date()): ScheduleErrors {
  const errors: ScheduleErrors = {}

  if (!values.patientId) errors.patientId = "Select a patient."

  const type = values.appointmentType.trim()
  if (!type) errors.appointmentType = "Appointment type is required."
  else if (type.length > MAX_TYPE_LENGTH) errors.appointmentType = `Use ${MAX_TYPE_LENGTH} characters or fewer.`

  if (!values.date) errors.date = "Choose a date."
  else if (!isValidPlainDate(values.date)) errors.date = "Enter a valid date."

  if (!values.time) errors.time = "Choose a time."
  else if (!TIME.test(values.time)) errors.time = "Enter a valid time."

  if (!errors.date && !errors.time) {
    const instant = manilaInstant(values.date, values.time)
    if (!instant) errors.date = "Enter a valid date and time."
    else if (instant.getTime() <= now.getTime()) errors.time = "The appointment must be in the future."
  }

  if (values.notes.trim().length > MAX_NOTES_LENGTH) errors.notes = `Use ${MAX_NOTES_LENGTH} characters or fewer.`

  return errors
}

export { todayDateKey }

// ---------- RPC ----------

/** Carries a message that is safe to show to the user. */
export class ScheduleError extends Error {}

// Messages raised by schedule_appointment for bad input; safe to show as written.
const KNOWN_VALIDATION_MESSAGES = new Set([
  "Patient is required",
  "Appointment type is required",
  "Appointment type is too long",
  "Appointment date and time are required",
  "Appointment time must be in the future",
  "Notes are too long",
  "Appointments can only be scheduled for active patients",
])

const GENERIC = "We couldn't schedule the appointment. Please try again."

function describeError(error: { message: string; code?: string }): string {
  switch (error.code) {
    case "28000":
      return "Your session has expired. Please sign in again."
    case "42501":
      return "You don't have permission to schedule appointments."
    case "P0002":
      return "This patient no longer exists or you don't have access to them."
    case "22023":
      if (KNOWN_VALIDATION_MESSAGES.has(error.message)) return `${error.message}.`
      if (/employee/i.test(error.message)) {
        return "The selected employee is no longer available. Please choose another employee or leave it unassigned."
      }
      return "Some of the details are not valid. Check the form and try again."
    case "22007":
    case "22008":
      return "The date or time is not valid."
    case "23503":
      return "The patient or employee no longer exists. Reload the page and try again."
    case "PGRST202":
      return "Scheduling isn't available right now. Contact your administrator."
    default:
      return /failed to fetch|network/i.test(error.message)
        ? "Unable to reach the server. Check your connection and try again."
        : GENERIC
  }
}

/**
 * Creates an appointment through the schedule_appointment RPC (one atomic call: appointment
 * plus activity log). Status is always 'scheduled', decided by the database. Throws ScheduleError.
 */
export async function scheduleAppointment(values: ScheduleFormValues): Promise<void> {
  const instant = manilaInstant(values.date, values.time)
  if (!instant) throw new ScheduleError("The date or time is not valid.")

  const { error } = await supabase.rpc("schedule_appointment", {
    p_patient_id: values.patientId,
    p_appointment_type: values.appointmentType.trim(),
    p_appointment_date: instant.toISOString(),
    // Always sent (null when unassigned) so the 5-argument signature is matched unambiguously.
    p_employee_id: values.employeeId || null,
    p_notes: values.notes.trim() || null,
  })
  if (error) throw new ScheduleError(describeError(error))
}

// ---------- Selector data ----------

/** Active patients matching the search, as "Name (CC-1006)" options. RLS decides what is visible. */
export async function fetchSchedulablePatients(search: string): Promise<Option[]> {
  let query = supabase
    .from("patients")
    .select("id, patient_code, first_name, last_name")
    .eq("status", "active")
  for (const filter of buildSearchFilters(search)) query = query.or(filter)
  const { data, error } = await query
    .order("last_name")
    .order("first_name")
    .order("id")
    .limit(PATIENT_OPTION_LIMIT)
  if (error) throw new Error(error.message)
  return data.map((p) => ({ id: p.id, label: `${`${p.first_name} ${p.last_name}`.trim()} (${p.patient_code})` }))
}

/** One patient as an option, or null when not visible. Used when the patient is fixed by the entry point. */
export async function fetchPatientOption(patientId: string): Promise<Option | null> {
  const { data, error } = await supabase
    .from("patients")
    .select("id, patient_code, first_name, last_name")
    .eq("id", patientId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  return { id: data.id, label: `${`${data.first_name} ${data.last_name}`.trim()} (${data.patient_code})` }
}

/** The patient's active coordinator (status = 'active' AND ended_at IS NULL), or null. */
export async function fetchActiveCoordinatorId(patientId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("patient_assignments")
    .select("employee_id")
    .eq("patient_id", patientId)
    .eq("status", "active")
    .is("ended_at", null)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data?.employee_id ?? null
}

/**
 * Appointment types already in use, newest first, as suggestions. PostgREST has no DISTINCT,
 * so a bounded sample of recent rows is de-duplicated here (case-insensitive).
 */
export async function fetchAppointmentTypeSuggestions(): Promise<string[]> {
  const { data, error } = await supabase
    .from("appointments")
    .select("appointment_type")
    .order("created_at", { ascending: false })
    .limit(TYPE_SUGGESTION_SAMPLE)
  if (error) throw new Error(error.message)
  const seen = new Set<string>()
  const types: string[] = []
  for (const row of data) {
    const value = row.appointment_type?.trim()
    if (value && !seen.has(value.toLowerCase())) {
      seen.add(value.toLowerCase())
      types.push(value)
    }
  }
  return types.sort((a, b) => a.localeCompare(b))
}
