import { manilaInstant } from "@/lib/appointmentScheduling"
import { manilaParts } from "@/lib/appointmentUpdates"
import { isValidPlainDate } from "@/lib/datetime"
import { one } from "@/lib/patients"
import { supabase } from "@/lib/supabase"
import { MAX_DESCRIPTION_LENGTH, MAX_TITLE_LENGTH } from "@/lib/taskCreation"

export type TaskStatus = "pending" | "in_progress" | "completed" | "cancelled"

export interface TaskDetail {
  id: string
  title: string
  description: string | null
  priority: string
  status: string
  dueDate: string | null
  completedAt: string | null
  assigneeId: string | null
  assigneeName: string | null
  patient: { id: string; code: string; name: string } | null
}

interface RawPatient {
  id: string
  patient_code: string
  first_name: string
  last_name: string
}

interface RawDetail {
  id: string
  title: string
  description: string | null
  priority: string
  status: string
  due_date: string | null
  completed_at: string | null
  assigned_to: string | null
  patient: RawPatient | RawPatient[] | null
  assignee: { full_name: string } | { full_name: string }[] | null
}

/** One task under the signed-in user's RLS, or null when none is visible. */
export async function fetchTaskDetail(id: string): Promise<TaskDetail | null> {
  const { data, error } = await supabase
    .from("tasks")
    .select(
      "id, title, description, priority, status, due_date, completed_at, assigned_to, " +
        "patient:patients(id, patient_code, first_name, last_name), " +
        "assignee:profiles!assigned_to(full_name)"
    )
    .eq("id", id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null

  const raw = data as unknown as RawDetail
  const patient = one(raw.patient)
  return {
    id: raw.id,
    title: raw.title,
    description: raw.description,
    priority: raw.priority,
    status: raw.status,
    dueDate: raw.due_date,
    completedAt: raw.completed_at,
    assigneeId: raw.assigned_to,
    assigneeName: one(raw.assignee)?.full_name ?? null,
    patient: patient
      ? { id: patient.id, code: patient.patient_code, name: `${patient.first_name} ${patient.last_name}`.trim() }
      : null,
  }
}

// ---------- Which actions each role is offered ----------
// The database allows employees to change only the status of tasks assigned to them (the existing
// restrict_employee_task_updates trigger). It does not limit which status they pick, so the UI offers
// the normal workflow only: start, complete, reopen. Cancelling is left to managers.

export interface StatusAction {
  status: TaskStatus
  label: string
  message: string
  confirm?: string
  primary?: boolean
}

export function quickTaskActions(isManagement: boolean, status: string): StatusAction[] {
  const start: StatusAction = { status: "in_progress", label: "Start", message: "Task started." }
  const complete: StatusAction = { status: "completed", label: "Mark completed", message: "Task marked as completed.", primary: true }
  const cancel: StatusAction = {
    status: "cancelled",
    label: "Cancel task",
    message: "Task cancelled.",
    confirm: "Cancel this task? It will stay in the list as cancelled.",
  }
  const reopen: StatusAction = { status: "pending", label: "Reopen", message: "Task reopened." }

  switch (status) {
    case "pending":
      return isManagement ? [start, complete, cancel] : [start, complete]
    case "in_progress":
      return isManagement ? [complete, cancel] : [complete]
    case "completed":
      return [reopen]
    case "cancelled":
      return isManagement ? [reopen] : []
    default:
      return []
  }
}

// ---------- Edit form (owners and managers) ----------

export interface TaskEditValues {
  title: string
  description: string
  priority: string
  status: string
  employeeId: string
  dueDate: string
  dueTime: string
}

export type TaskEditField = "title" | "description" | "dueDate" | "dueTime"
export type TaskEditErrors = Partial<Record<TaskEditField, string>>

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export function initialTaskEditValues(t: TaskDetail): TaskEditValues {
  const { date, time } = manilaParts(t.dueDate)
  return {
    title: t.title,
    description: t.description ?? "",
    priority: t.priority,
    status: t.status,
    employeeId: t.assigneeId ?? "",
    dueDate: date,
    dueTime: time,
  }
}

/** Only the fields that differ from the saved task. completed_at and updated_at are set by the database. */
export function buildTaskPatch(original: TaskDetail, values: TaskEditValues): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  const before = initialTaskEditValues(original)

  const title = values.title.trim()
  if (title !== original.title.trim()) patch.title = title
  const description = values.description.trim()
  if (description !== (original.description ?? "").trim()) patch.description = description || null
  if (values.priority !== original.priority) patch.priority = values.priority
  if (values.status !== original.status) patch.status = values.status
  if (values.employeeId !== before.employeeId) patch.assigned_to = values.employeeId || null
  if (values.dueDate !== before.dueDate || values.dueTime !== before.dueTime) {
    const instant = values.dueDate ? manilaInstant(values.dueDate, values.dueTime) : null
    patch.due_date = instant ? instant.toISOString() : null
  }
  return patch
}

/** Client-side checks for instant feedback. The database still enforces its constraints and RLS. */
export function validateTaskEdit(original: TaskDetail, values: TaskEditValues, now: Date = new Date()): TaskEditErrors {
  const errors: TaskEditErrors = {}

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
      const before = initialTaskEditValues(original)
      const edited = values.dueDate !== before.dueDate || values.dueTime !== before.dueTime
      if (!instant) errors.dueDate = "Enter a valid date and time."
      // An untouched due time is left alone (it may have passed); a new one must be in the future.
      else if (edited && instant.getTime() <= now.getTime()) errors.dueTime = "The due time must be in the future."
    }
  }
  return errors
}

// ---------- Update ----------

/** Carries a message that is safe to show to the user. */
export class TaskUpdateError extends Error {}

const GENERIC = "We couldn't update the task. Please try again."

function describeError(error: { message: string; code?: string }): string {
  if (/management-controlled task fields/i.test(error.message)) {
    return "You can only change the status of a task assigned to you."
  }
  switch (error.code) {
    case "42501":
      return "You don't have permission to make this change."
    case "23503":
      return "The selected employee no longer exists. Reload the page and try again."
    case "23514":
    case "22P02":
    case "22007":
    case "22008":
      return "Some of the details are not valid. Check the form and try again."
    default:
      return /failed to fetch|network/i.test(error.message)
        ? "Unable to reach the server. Check your connection and try again."
        : GENERIC
  }
}

/**
 * Applies a partial change with a direct update. RLS decides who may update which task and the existing
 * employee trigger limits employees to the status; the track_task_changes trigger sets completed_at and
 * writes the completion log in the same statement. An empty result means the task is gone or not accessible.
 */
export async function updateTask(taskId: string, patch: Record<string, unknown>): Promise<void> {
  const { data, error } = await supabase.from("tasks").update(patch).eq("id", taskId).select("id")
  if (error) throw new TaskUpdateError(describeError(error))
  if (!data || data.length === 0) {
    throw new TaskUpdateError("This task no longer exists or you don't have access to it.")
  }
}
