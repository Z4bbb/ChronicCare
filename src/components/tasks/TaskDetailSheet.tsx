import { useRef, useState, type FormEvent, type ReactNode } from "react"
import { CircleAlert, Loader2 } from "lucide-react"
import { Link } from "react-router-dom"
import { FormField } from "@/components/patients/FormField"
import { TaskPriorityBadge, TaskStatusBadge } from "@/components/patients/badges"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { todayDateKey } from "@/lib/appointmentScheduling"
import { formatDateTime, humanize } from "@/lib/datetime"
import { fetchCoordinatorOptions } from "@/lib/patients"
import { MAX_DESCRIPTION_LENGTH, MAX_TITLE_LENGTH } from "@/lib/taskCreation"
import { TASK_PRIORITIES, TASK_STATUSES, taskDueState } from "@/lib/tasks"
import {
  TaskUpdateError,
  buildTaskPatch,
  fetchTaskDetail,
  initialTaskEditValues,
  quickTaskActions,
  updateTask,
  validateTaskEdit,
  type TaskDetail,
  type TaskEditErrors,
  type TaskEditField,
  type TaskEditValues,
} from "@/lib/taskUpdates"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
const GENERIC = "We couldn't update the task. Please try again."
const FIELD_ORDER: TaskEditField[] = ["title", "description", "dueDate", "dueTime"]
const describedBy = (id: string, error?: string) => (error ? `${id}-error` : undefined)

interface Props {
  open: boolean
  /** The task to show; the sheet stays closed while null. */
  taskId: string | null
  isManagement: boolean
  onOpenChange: (open: boolean) => void
  /** Called after the database accepted a change; the caller refreshes its data. */
  onUpdated: (message: string) => void
}

export function TaskDetailSheet({ open, taskId, isManagement, onOpenChange, onUpdated }: Props) {
  return (
    <Sheet open={open && taskId !== null} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto data-[side=right]:sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Task</SheetTitle>
          <SheetDescription>
            {isManagement ? "View, edit or change the status." : "View the task and update its status."}
          </SheetDescription>
        </SheetHeader>
        {/* Mounted only while open, so each opening starts from fresh data. */}
        {taskId && (
          <DetailBody
            key={taskId}
            taskId={taskId}
            isManagement={isManagement}
            onClose={() => onOpenChange(false)}
            onUpdated={(message) => {
              onOpenChange(false)
              onUpdated(message)
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm break-words">{children}</dd>
    </div>
  )
}

const dash = <span className="text-muted-foreground">—</span>

interface BodyProps {
  taskId: string
  isManagement: boolean
  onClose: () => void
  onUpdated: (message: string) => void
}

function DetailBody({ taskId, isManagement, onClose, onUpdated }: BodyProps) {
  const [attempt, setAttempt] = useState(0)
  const state = useAsyncResult(`task:${taskId}:${attempt}`, () => fetchTaskDetail(taskId))
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false) // blocks a second request fired before React re-renders
  const [error, setError] = useState<string | null>(null)

  async function run(patch: Record<string, unknown>, successMessage: string) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      await updateTask(taskId, patch)
      onUpdated(successMessage)
    } catch (e) {
      setError(e instanceof TaskUpdateError ? e.message : GENERIC)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  if (state.status === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 px-4 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Loading task…
      </p>
    )
  }

  if (state.status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 px-4 text-sm text-destructive">
        <span className="flex items-start gap-2">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Couldn't load this task. {state.message}
        </span>
        <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </div>
    )
  }

  const t = state.data
  if (t === null) {
    return (
      <div className="flex flex-col gap-3 px-4 text-sm">
        <p className="font-medium">Task not found</p>
        <p className="text-muted-foreground">It doesn't exist or you don't have access to it.</p>
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={onClose}>
          Close
        </Button>
      </div>
    )
  }

  if (editing && isManagement) {
    return (
      <EditForm
        task={t}
        busy={busy}
        error={error}
        onCancel={() => {
          setError(null)
          setEditing(false)
        }}
        onSave={(patch) => {
          const only = Object.keys(patch)
          const message = only.length === 1 && only[0] === "status" ? "Task status updated." : "Task updated."
          void run(patch, message)
        }}
      />
    )
  }

  const quick = quickTaskActions(isManagement, t.status)
  const due = taskDueState(t.status, t.dueDate)

  return (
    <div className="flex flex-col gap-4 px-4 pb-4">
      <div>
        <p className="font-medium">{t.title}</p>
        {t.description?.trim() && <p className="mt-1 text-sm whitespace-pre-line text-muted-foreground">{t.description.trim()}</p>}
      </div>

      <dl className="grid gap-4 sm:grid-cols-2">
        <Field label="Status">
          <TaskStatusBadge status={t.status} />
        </Field>
        <Field label="Priority">
          <TaskPriorityBadge priority={t.priority} />
        </Field>
        <Field label="Due (Manila)">
          <span className="flex flex-wrap items-center gap-1.5">
            {formatDateTime(t.dueDate) || <span className="text-muted-foreground">No due date</span>}
            {due === "overdue" && <Badge variant="destructive">Overdue</Badge>}
          </span>
        </Field>
        <Field label="Assigned to">
          {t.assigneeName ?? <span className="text-muted-foreground">{t.assigneeId ? "Assigned" : "Unassigned"}</span>}
        </Field>
        <Field label="Patient">
          {t.patient ? (
            <>
              <Link to={`/patients/${t.patient.id}`} className="font-medium hover:underline">
                {t.patient.name || t.patient.code}
              </Link>
              <p className="font-mono text-xs text-muted-foreground">{t.patient.code}</p>
            </>
          ) : (
            dash
          )}
        </Field>
        {t.status === "completed" && <Field label="Completed">{formatDateTime(t.completedAt) || dash}</Field>}
      </dl>

      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </p>
      )}

      {!isManagement && t.status === "cancelled" && (
        <p className="text-sm text-muted-foreground">This task was cancelled. Only a manager can change it.</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {quick.map((action) => (
          <Button
            key={action.status}
            type="button"
            size="sm"
            variant={action.primary ? "default" : "outline"}
            disabled={busy}
            onClick={() => {
              if (action.confirm && !window.confirm(action.confirm)) return
              void run({ status: action.status }, action.message)
            }}
          >
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {action.label}
          </Button>
        ))}
        {isManagement && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setEditing(true)}>
            Edit
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  )
}

interface EditProps {
  task: TaskDetail
  busy: boolean
  error: string | null
  onCancel: () => void
  onSave: (patch: Record<string, unknown>) => void
}

/** Owners and managers only; the sheet never renders it for employees (RLS and the trigger enforce it too). */
function EditForm({ task, busy, error, onCancel, onSave }: EditProps) {
  const [values, setValues] = useState<TaskEditValues>(() => initialTaskEditValues(task))
  const [errors, setErrors] = useState<TaskEditErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const employees = useAsyncResult("task-edit-employees", fetchCoordinatorOptions)

  // The current assignee may not be an active employee any more; keep them selectable so the form doesn't silently unassign.
  const baseOptions = employees.status === "ready" ? employees.data : []
  const currentMissing = task.assigneeId !== null && !baseOptions.some((o) => o.id === task.assigneeId)
  const employeeOptions = currentMissing
    ? [{ id: task.assigneeId as string, label: `${task.assigneeName ?? "Current assignee"} (not an active employee)` }, ...baseOptions]
    : baseOptions

  function setField<K extends keyof TaskEditValues>(key: K, value: TaskEditValues[K]) {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => (key in e ? { ...e, [key]: undefined } : e))
    setFormError(null)
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const found = validateTaskEdit(task, values)
    setErrors(found)
    const first = FIELD_ORDER.find((f) => found[f])
    if (first) {
      document.getElementById(`edit-${first}`)?.focus()
      return
    }
    const patch = buildTaskPatch(task, values)
    if (Object.keys(patch).length === 0) {
      setFormError("There are no changes to save.")
      return
    }
    setFormError(null)
    onSave(patch)
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 px-4 pb-4">
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
        <FormField id="edit-title" label="Title" required error={errors.title}>
          <Input
            id="edit-title"
            value={values.title}
            onChange={(e) => setField("title", e.target.value)}
            maxLength={MAX_TITLE_LENGTH}
            autoComplete="off"
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={describedBy("edit-title", errors.title)}
          />
        </FormField>

        <FormField id="edit-description" label="Description" error={errors.description}>
          <Textarea
            id="edit-description"
            value={values.description}
            onChange={(e) => setField("description", e.target.value)}
            maxLength={MAX_DESCRIPTION_LENGTH}
            rows={3}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={describedBy("edit-description", errors.description)}
          />
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField id="edit-status" label="Status">
            <select id="edit-status" className={selectClass} value={values.status} onChange={(e) => setField("status", e.target.value)}>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </select>
          </FormField>
          <FormField id="edit-priority" label="Priority">
            <select id="edit-priority" className={selectClass} value={values.priority} onChange={(e) => setField("priority", e.target.value)}>
              {TASK_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {humanize(p)}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <FormField
          id="edit-employee"
          label="Assigned employee"
          hint={employees.status === "error" ? "Couldn't load employees; the current assignment is kept." : undefined}
        >
          <select id="edit-employee" className={selectClass} value={values.employeeId} onChange={(e) => setField("employeeId", e.target.value)}>
            <option value="">Unassigned</option>
            {employeeOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField id="edit-dueDate" label="Due date" error={errors.dueDate}>
            <Input
              id="edit-dueDate"
              type="date"
              value={values.dueDate}
              min={todayDateKey()}
              onChange={(e) => setField("dueDate", e.target.value)}
              aria-invalid={errors.dueDate ? true : undefined}
              aria-describedby={describedBy("edit-dueDate", errors.dueDate)}
            />
          </FormField>
          <FormField id="edit-dueTime" label="Due time" error={errors.dueTime}>
            <Input
              id="edit-dueTime"
              type="time"
              value={values.dueTime}
              onChange={(e) => setField("dueTime", e.target.value)}
              aria-invalid={errors.dueTime ? true : undefined}
              aria-describedby={describedBy("edit-dueTime", errors.dueTime)}
            />
          </FormField>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">
          Clear both to remove the due date. Times are in Manila time (UTC+8).
        </p>
      </fieldset>

      {(formError || error) && (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{formError ?? error}</span>
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Back
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          {busy ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  )
}
