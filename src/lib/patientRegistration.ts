import { isValidPlainDate, todayDateKey } from "@/lib/datetime"
import { supabase } from "@/lib/supabase"

export interface RegistrationFormValues {
  firstName: string
  lastName: string
  /** YYYY-MM-DD or "" */
  dateOfBirth: string
  contactNumber: string
  email: string
  /** YYYY-MM-DD or "" (blank lets the database default to today) */
  enrollmentDate: string
  notes: string
  conditionIds: string[]
  /** Optional care coordinator (an employee profile id); "" = none. The database creates the assignment. */
  coordinatorId: string
}

export type RegistrationField =
  | "firstName"
  | "lastName"
  | "dateOfBirth"
  | "email"
  | "enrollmentDate"
  | "coordinatorId"
export type RegistrationErrors = Partial<Record<RegistrationField, string>>

export const EMPTY_FORM_VALUES: Omit<RegistrationFormValues, "enrollmentDate"> = {
  firstName: "",
  lastName: "",
  dateOfBirth: "",
  contactNumber: "",
  email: "",
  notes: "",
  conditionIds: [],
  coordinatorId: "",
}

// Same shape the database function checks, so client and server agree.
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const MIN_DATE_OF_BIRTH = "1900-01-01"

/** Client-side checks for instant feedback. The database function validates again. */
export function validateRegistration(values: RegistrationFormValues): RegistrationErrors {
  const errors: RegistrationErrors = {}
  const today = todayDateKey()

  if (!values.firstName.trim()) errors.firstName = "First name is required."
  if (!values.lastName.trim()) errors.lastName = "Last name is required."

  const email = values.email.trim()
  if (email && !EMAIL.test(email)) errors.email = "Enter a valid email address."

  // Dates stay YYYY-MM-DD strings throughout: no Date objects, so no timezone shifts.
  const dob = values.dateOfBirth.trim()
  if (dob) {
    if (!isValidPlainDate(dob)) errors.dateOfBirth = "Enter a valid date."
    else if (dob > today) errors.dateOfBirth = "Date of birth cannot be in the future."
    else if (dob < MIN_DATE_OF_BIRTH) errors.dateOfBirth = "Date of birth is too far in the past."
  }

  const enrolled = values.enrollmentDate.trim()
  if (enrolled && !isValidPlainDate(enrolled)) errors.enrollmentDate = "Enter a valid date."

  return errors
}

export interface RegisteredPatient {
  id: string
  patientCode: string
}

/** Carries a message that is safe to show to the user. */
export class RegistrationError extends Error {}

// Messages raised by register_patient for bad input; safe to show as written.
const KNOWN_VALIDATION_MESSAGES = new Set([
  "First name is required",
  "Last name is required",
  "Email address is not valid",
  "Date of birth is out of range",
])

const GENERIC = "We couldn't register the patient. Please try again."

const COORDINATOR_UNAVAILABLE =
  "The selected care coordinator is no longer available. Please choose another coordinator."

function describeError(error: { message: string; code?: string }, coordinatorSelected: boolean): string {
  switch (error.code) {
    case "28000":
      return "Your session has expired. Please sign in again."
    case "42501":
      return "You don't have permission to register patients."
    case "22023":
      // The function's own field messages stay as they are. Any other invalid-parameter
      // error with a coordinator selected is the coordinator being missing/ineligible.
      if (KNOWN_VALIDATION_MESSAGES.has(error.message)) return `${error.message}.`
      if (coordinatorSelected || /coordinator/i.test(error.message)) return COORDINATOR_UNAVAILABLE
      return "Some of the details are not valid. Check the form and try again."
    case "22007":
    case "22008":
      return "One of the dates is not valid."
    case "23503":
      return "One or more selected conditions are no longer available. Reload the page and try again."
    case "23505":
      return "A patient code could not be assigned. Please try again."
    case "PGRST202":
      return "Patient registration is not available right now. Contact your administrator."
    default:
      return /failed to fetch|network/i.test(error.message)
        ? "Unable to reach the server. Check your connection and try again."
        : GENERIC
  }
}

const orNull = (value: string) => value.trim() || null

/**
 * Registers a patient through the register_patient RPC (one atomic call: patient,
 * condition links and activity log). The patient code and status are decided by the
 * database; they are never sent from here. Throws RegistrationError with a user-safe message.
 */
export async function registerPatient(values: RegistrationFormValues): Promise<RegisteredPatient> {
  const { data, error } = await supabase.rpc("register_patient", {
    p_first_name: values.firstName.trim(),
    p_last_name: values.lastName.trim(),
    p_date_of_birth: orNull(values.dateOfBirth),
    p_contact_number: orNull(values.contactNumber),
    p_email: orNull(values.email),
    p_enrollment_date: orNull(values.enrollmentDate),
    p_notes: orNull(values.notes),
    p_condition_ids: values.conditionIds,
    // Always sent (null when none) so the 9-argument signature is matched unambiguously.
    p_coordinator_id: orNull(values.coordinatorId),
  })
  if (error) throw new RegistrationError(describeError(error, orNull(values.coordinatorId) !== null))

  // The function returns one patients row; tolerate it arriving wrapped in an array.
  const row: unknown = Array.isArray(data) ? data[0] : data
  const created = row as { id?: unknown; patient_code?: unknown } | null
  if (!created || typeof created.id !== "string" || typeof created.patient_code !== "string") {
    throw new RegistrationError(GENERIC)
  }
  return { id: created.id, patientCode: created.patient_code }
}
