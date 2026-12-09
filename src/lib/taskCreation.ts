import { manilaInstant } from "@/lib/appointmentScheduling"
import { isValidPlainDate } from "@/lib/datetime"
import { supabase } from "@/lib/supabase"

export const MAX_TITLE_LENGTH = 200
export const MAX_DESCRIPTION_LENGTH = 2000

/** Values allowed by tasks_priority_check. New tasks always start as 'pending'. */
export const CREATE_PRIORITIES = ["low", "medium", "high", "urgent"] as const
export type CreatePriority = (typeof CREATE_PRIORITIES)[number]

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export interface TaskFormValues {
  title: string
  description: string
  /** "" = no patient. */
  patientId: string
  /** Employee profile id; "" = unassigned. */
  employeeId: string
  priority: CreatePriority
  /** Manila calendar date, YYYY-MM-DD; "" = no due date. */
  dueDate: string
  /** Manila wall-clock time, HH:MM; required when a due date is set. */
  dueTime: string
}

export type TaskField = "title" | "description" | "dueDate" | "dueTime"
export type TaskErrors = Partial<Record<TaskField, string>>

export const emptyTaskValues: TaskFormValues = {
  title: "",
  description: "",
  patientId: "",
  employeeId: "",
  priority: "medium",
  dueDate: "",
  dueTime: "",
}

/** Client-side checks for instant feedback. The database still enforces its own constraints and RLS. */
export function validateTask(values: TaskFormValues, now: Date = new Date()): TaskErrors {
  const errors: TaskErrors = {}

  const title = values.title.trim()
  if (!title) errors.title = "Title is required."
  else if (title.length > MAX_TITLE_LENGTH) errors.title = `Use ${MAX_TITLE_LENGTH} characters or fewer.`

  if (values.description.trim().length > MAX_DESCRIPTION_LENGTH) {
    errors.description = `Use ${MAX_DESCRIPTION_LENGTH} characters or fewer.`
  }

  if (values.dueDate || values.dueTime) {
    if (!values.dueDate) errors.dueDate = "Choose a date, or clear the time."
    else if (!isValidPlainDate(values.dueDate)) errors.dueDate = "Enter a valid date."

    if (!values.dueTime) errors.dueTime = "Choose a time."
    else if (!TIME.test(values.dueTime)) errors.dueTime = "Enter a valid time."

    if (!errors.dueDate && !errors.dueTime) {
      const instant = manilaInstant(values.dueDate, values.dueTime)
      if (!instant) errors.dueDate = "Enter a valid date and time."
      else if (instant.getTime() <= now.getTime()) errors.dueTime = "The due time must be in the future."
    }
  }

  return errors
}

/** Carries a message that is safe to show to the user. */
export class TaskCreateError extends Error {}

const GENERIC = "We couldn't create the task. Please try again."

function describeError(error: { message: string; code?: string }): string {
  switch (error.code) {
    case "42501":
      return "You don't have permission to create tasks."
    case "23503":
      return "The selected patient or employee no longer exists. Reload the page and try again."
    case "23514":
    case "22P02":
      return "Some of the details are not valid. Check the form and try again."
    default:
      return /failed to fetch|network/i.test(error.message)
        ? "Unable to reach the server. Check your connection and try again."
        : GENERIC
  }
}

/**
 * Creates a task with a direct insert. RLS ("Managers can manage tasks": FOR ALL, WITH CHECK
 * is_owner_or_manager) is what authorises it; employees are rejected by the database.
 * status is explicit 'pending' (never completed); created_by has no database default, so it
 * is set to the signed-in user. Throws TaskCreateError.
 */
export async function createTask(values: TaskFormValues): Promise<void> {
  const { data: session } = await supabase.auth.getSession()
  const userId = session.session?.user.id
  if (!userId) throw new TaskCreateError("Your session has expired. Please sign in again.")

  let dueDate: string | null = null
  if (values.dueDate) {
    const instant = manilaInstant(values.dueDate, values.dueTime)
    if (!instant) throw new TaskCreateError("The due date or time is not valid.")
    dueDate = instant.toISOString()
  }

  const { error } = await supabase.from("tasks").insert({
    title: values.title.trim(),
    description: values.description.trim() || null,
    patient_id: values.patientId || null,
    assigned_to: values.employeeId || null,
    priority: values.priority,
    status: "pending",
    due_date: dueDate,
    created_by: userId,
  })
  if (error) throw new TaskCreateError(describeError(error))
}
