import { MAX_NOTES_LENGTH, MAX_TYPE_LENGTH, manilaInstant } from "@/lib/appointmentScheduling"
import { TIME_ZONE } from "@/lib/datetime"
import { one } from "@/lib/patients"
import { supabase } from "@/lib/supabase"

export type AppointmentStatus = "scheduled" | "completed" | "missed" | "cancelled"

export interface AppointmentDetail {
  id: string
  patient: { id: string; code: string; name: string } | null
  type: string | null
  /** timestamptz ISO string */
  date: string | null
  status: string
  notes: string | null
  employeeId: string | null
  employeeName: string | null
}

interface RawDetail {
  id: string
  appointment_type: string | null
  appointment_date: string | null
  status: string
  notes: string | null
  assigned_employee_id: string | null
  patient:
    | { id: string; patient_code: string; first_name: string; last_name: string }
    | { id: string; patient_code: string; first_name: string; last_name: string }[]
    | null
  employee: { full_name: string } | { full_name: string }[] | null
}

/** One appointment under the signed-in user's RLS, or null when none is visible. */
export async function fetchAppointmentDetail(id: string): Promise<AppointmentDetail | null> {
  const { data, error } = await supabase
    .from("appointments")
    .select(
      "id, appointment_type, appointment_date, status, notes, assigned_employee_id, " +
        "patient:patients(id, patient_code, first_name, last_name), " +
        "employee:profiles!assigned_employee_id(full_name)"
    )
    .eq("id", id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null

  const raw = data as unknown as RawDetail
  const patient = one(raw.patient)
  return {
    id: raw.id,
    patient: patient
      ? { id: patient.id, code: patient.patient_code, name: `${patient.first_name} ${patient.last_name}`.trim() }
      : null,
    type: raw.appointment_type,
    date: raw.appointment_date,
    status: raw.status,
    notes: raw.notes,
    employeeId: raw.assigned_employee_id,
    employeeName: one(raw.employee)?.full_name ?? null,
  }
}

// ---------- Which actions each role is offered ----------
// The database enforces these again (update_appointment + the employee trigger); this only decides what to show.

/** Status changes offered from a quick-action button. Reopening is a separate, explicit flow. */
export function quickStatusActions(isManagement: boolean, status: string): AppointmentStatus[] {
  if (status !== "scheduled") return []
  return isManagement ? ["completed", "missed", "cancelled"] : ["completed", "missed"]
}

/** True while the appointment time is still ahead. "Missed" is only allowed once it has passed (also enforced by the database). */
export function isUpcoming(iso: string | null | undefined, now: Date = new Date()): boolean {
  if (!iso) return false
  const time = new Date(iso).getTime()
  return !Number.isNaN(time) && time > now.getTime()
}

export const canEditDetails = (isManagement: boolean, status: string) => isManagement || status === "scheduled"
export const canReopen = (isManagement: boolean, status: string) => isManagement && status !== "scheduled"

// ---------- Manila date/time helpers ----------

const partsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

/** A timestamptz as Manila { date: YYYY-MM-DD, time: HH:MM } for the form inputs. */
export function manilaParts(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "", time: "" }
  const instant = new Date(iso)
  if (Number.isNaN(instant.getTime())) return { date: "", time: "" }
  const p = Object.fromEntries(partsFormatter.formatToParts(instant).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

// ---------- Edit form ----------

export interface EditValues {
  appointmentType: string
  employeeId: string
  date: string
  time: string
  notes: string
}

export type EditField = "appointmentType" | "date" | "time" | "notes"
export type EditErrors = Partial<Record<EditField, string>>

export function initialEditValues(a: AppointmentDetail): EditValues {
  const { date, time } = manilaParts(a.date)
  return {
    appointmentType: a.type ?? "",
    employeeId: a.employeeId ?? "",
    date,
    time,
    notes: a.notes ?? "",
  }
}

/** Only the fields that differ from the saved appointment, in the shape update_appointment expects. */
export function buildPatch(
  original: AppointmentDetail,
  values: EditValues,
  opts: { isManagement: boolean; reopen: boolean }
): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  const before = initialEditValues(original)

  const notes = values.notes.trim()
  if (notes !== (original.notes ?? "").trim()) patch.notes = notes || null

  if (opts.isManagement) {
    const type = values.appointmentType.trim()
    if (type !== (original.type ?? "").trim()) patch.appointment_type = type
    if (values.employeeId !== before.employeeId) patch.assigned_employee_id = values.employeeId || null
    if (values.date !== before.date || values.time !== before.time || opts.reopen) {
      const instant = manilaInstant(values.date, values.time)
      if (instant) patch.appointment_date = instant.toISOString()
    }
    if (opts.reopen) patch.status = "scheduled"
  }
  return patch
}

/** Client-side checks for instant feedback. The database function validates again. */
export function validateEdit(
  original: AppointmentDetail,
  values: EditValues,
  opts: { isManagement: boolean; reopen: boolean },
  now: Date = new Date()
): EditErrors {
  const errors: EditErrors = {}

  if (values.notes.trim().length > MAX_NOTES_LENGTH) errors.notes = `Use ${MAX_NOTES_LENGTH} characters or fewer.`
  if (!opts.isManagement) return errors

  const type = values.appointmentType.trim()
  if (!type) errors.appointmentType = "Appointment type is required."
  else if (type.length > MAX_TYPE_LENGTH) errors.appointmentType = `Use ${MAX_TYPE_LENGTH} characters or fewer.`

  if (!values.date) errors.date = "Choose a date."
  if (!values.time) errors.time = "Choose a time."
  if (!errors.date && !errors.time) {
    const instant = manilaInstant(values.date, values.time)
    if (!instant) errors.date = "Enter a valid date and time."
    else {
      const before = initialEditValues(original)
      const dateEdited = values.date !== before.date || values.time !== before.time
      // A time that hasn't been edited is left alone (it may have passed); a new or reopened time must be in the future.
      if ((dateEdited || opts.reopen) && instant.getTime() <= now.getTime()) {
        errors.time = "The appointment must be in the future."
      }
    }
  }
  return errors
}

// ---------- RPC ----------

/** Carries a message that is safe to show to the user. */
export class AppointmentUpdateError extends Error {}

// Messages raised by update_appointment for bad input; safe to show as written.
const KNOWN_MESSAGES = new Set([
  "Appointment type is required",
  "Appointment type is too long",
  "Appointment date and time are required",
  "Appointment time must be in the future",
  "Notes are too long",
  "Only scheduled appointments can be rescheduled",
  "Choose a new future time to reopen this appointment",
  "An appointment can only be marked missed after its time",
  "Employees can only update the status and notes of an appointment",
  "Employees can only mark an appointment completed or missed",
  "Only managers can change an appointment that is no longer scheduled",
  "You can only update appointments for patients assigned to you",
])

const GENERIC = "We couldn't update the appointment. Please try again."

function describeError(error: { message: string; code?: string }): string {
  if (KNOWN_MESSAGES.has(error.message)) return `${error.message}.`
  switch (error.code) {
    case "28000":
      return "Your session has expired. Please sign in again."
    case "42501":
      return "You don't have permission to make this change."
    case "P0002":
      return "This appointment no longer exists or you don't have access to it."
    case "22023":
      return /employee/i.test(error.message)
        ? "The selected employee is no longer available. Please choose another employee or leave it unassigned."
        : "Some of the details are not valid. Check the form and try again."
    case "22007":
    case "22008":
      return "The date or time is not valid."
    case "22P02":
      return "Some of the details are not valid. Check the form and try again."
    case "PGRST202":
      return "Updating appointments isn't available right now. Contact your administrator."
    default:
      return /failed to fetch|network/i.test(error.message)
        ? "Unable to reach the server. Check your connection and try again."
        : GENERIC
  }
}

/**
 * Applies a partial change through the update_appointment RPC (one atomic call: update plus
 * activity log). Only the keys in `patch` are changed. Throws AppointmentUpdateError.
 */
export async function updateAppointment(appointmentId: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.rpc("update_appointment", {
    p_appointment_id: appointmentId,
    p_patch: patch,
  })
  if (error) throw new AppointmentUpdateError(describeError(error))
}
