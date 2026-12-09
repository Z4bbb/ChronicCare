import { useRef, useState, type FormEvent } from "react"
import { CircleAlert, Loader2 } from "lucide-react"
import { FormField } from "@/components/patients/FormField"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { fetchSchedulablePatients, todayDateKey } from "@/lib/appointmentScheduling"
import { humanize } from "@/lib/datetime"
import { fetchCoordinatorOptions } from "@/lib/patients"
import {
  CREATE_PRIORITIES,
  MAX_DESCRIPTION_LENGTH,
  MAX_TITLE_LENGTH,
  TaskCreateError,
  createTask,
  emptyTaskValues,
  validateTask,
  type CreatePriority,
  type TaskErrors,
  type TaskField,
  type TaskFormValues,
} from "@/lib/taskCreation"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive disabled:opacity-50 dark:bg-input/30"

const FIELD_ORDER: TaskField[] = ["title", "description", "dueDate", "dueTime"]
const GENERIC = "We couldn't create the task. Please try again."
// Matches the ids FormField renders for its error text.
const describedBy = (id: string, error?: string) => (error ? `${id}-error` : undefined)

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called after the database accepted the task; the caller refreshes its list. */
  onCreated: (message: string) => void
}

/** Owner/manager only: the caller must not render this for employees. RLS enforces it too. */
export function CreateTaskSheet({ open, onOpenChange, onCreated }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto data-[side=right]:sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Create task</SheetTitle>
          <SheetDescription>New tasks start as pending.</SheetDescription>
        </SheetHeader>
        {/* Mounted only while open, so the form starts fresh each time. */}
        <CreateForm
          onCancel={() => onOpenChange(false)}
          onCreated={(message) => {
            onOpenChange(false)
            onCreated(message)
          }}
        />
      </SheetContent>
    </Sheet>
  )
}

function CreateForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (message: string) => void }) {
  const [values, setValues] = useState<TaskFormValues>(emptyTaskValues)
  const [errors, setErrors] = useState<TaskErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false) // blocks a second submit fired before React re-renders

  const [patientLabel, setPatientLabel] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const search = useDebouncedValue(searchInput, 300).trim()
  const patientResults = useAsyncResult(`patients:${values.patientId ? "selected" : search}`, () =>
    values.patientId ? Promise.resolve([]) : fetchSchedulablePatients(search)
  )
  const [employeeAttempt, setEmployeeAttempt] = useState(0)
  const employees = useAsyncResult(`employees:${employeeAttempt}`, fetchCoordinatorOptions)

  // Only listed (active) employees are ever submitted.
  const employeeOptions = employees.status === "ready" ? employees.data : []
  const employeeValue = employeeOptions.some((o) => o.id === values.employeeId) ? values.employeeId : ""

  function setField<K extends keyof TaskFormValues>(key: K, value: TaskFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => (key in e ? { ...e, [key]: undefined } : e))
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (submittingRef.current) return

    const found = validateTask(values)
    setErrors(found)
    setSubmitError(null)
    const first = FIELD_ORDER.find((f) => found[f])
    if (first) {
      document.getElementById(first)?.focus()
      return
    }

    submittingRef.current = true
    setSubmitting(true)
    try {
      await createTask({ ...values, employeeId: employeeValue })
      onCreated("Task created.")
    } catch (e) {
      setSubmitError(e instanceof TaskCreateError ? e.message : GENERIC)
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 px-4 pb-4">
      <fieldset disabled={submitting} className="flex min-w-0 flex-col gap-4">
        <FormField id="title" label="Title" required error={errors.title}>
          <Input
            id="title"
            value={values.title}
            onChange={(e) => setField("title", e.target.value)}
            maxLength={MAX_TITLE_LENGTH}
            autoComplete="off"
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={describedBy("title", errors.title)}
          />
        </FormField>

        <FormField id="description" label="Description" error={errors.description}>
          <Textarea
            id="description"
            value={values.description}
            onChange={(e) => setField("description", e.target.value)}
            maxLength={MAX_DESCRIPTION_LENGTH}
            rows={3}
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={describedBy("description", errors.description)}
          />
        </FormField>

        {/* Patient (optional) */}
        <FormField id="patient-search" label="Patient" hint="Optional.">
          {values.patientId ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-sm">
              <span className="min-w-0 truncate">{patientLabel}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setField("patientId", "")}>
                Remove
              </Button>
            </div>
          ) : (
            <>
              <Input
                id="patient-search"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search name or patient code"
                maxLength={100}
              />
              <div className="max-h-40 overflow-y-auto rounded-lg border">
                {patientResults.status === "loading" && (
                  <p role="status" className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-hidden /> Searching…
                  </p>
                )}
                {patientResults.status === "error" && (
                  <p role="alert" className="p-2 text-sm text-destructive">
                    Couldn't load patients. {patientResults.message}
                  </p>
                )}
                {patientResults.status === "ready" && patientResults.data.length === 0 && (
                  <p className="p-2 text-sm text-muted-foreground">No active patients found.</p>
                )}
                {patientResults.status === "ready" && patientResults.data.length > 0 && (
                  <ul className="divide-y">
                    {patientResults.data.map((o) => (
                      <li key={o.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setPatientLabel(o.label)
                            setField("patientId", o.id)
                          }}
                          className="w-full px-2.5 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                        >
                          {o.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </FormField>

        {/* Assignee (optional) */}
        <div className="flex flex-col gap-1.5">
          {employees.status === "loading" && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Loading employees…
            </p>
          )}
          {employees.status === "error" && (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
              <span className="flex items-start gap-2">
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                Couldn't load employees. You can still create the task unassigned.
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => setEmployeeAttempt((n) => n + 1)}>
                Try again
              </Button>
            </div>
          )}
          {employees.status === "ready" && (
            <FormField
              id="employeeId"
              label="Assigned employee"
              hint={employeeOptions.length === 0 ? "No active employees are available." : "Optional."}
            >
              <select id="employeeId" className={selectClass} value={employeeValue} onChange={(e) => setField("employeeId", e.target.value)}>
                <option value="">Unassigned</option>
                {employeeOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </FormField>
          )}
        </div>

        <FormField id="priority" label="Priority">
          <select id="priority" className={selectClass} value={values.priority} onChange={(e) => setField("priority", e.target.value as CreatePriority)}>
            {CREATE_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {humanize(p)}
              </option>
            ))}
          </select>
        </FormField>

        {/* Due date and time (optional, Manila) */}
        <div className="grid grid-cols-2 gap-3">
          <FormField id="dueDate" label="Due date" error={errors.dueDate}>
            <Input
              id="dueDate"
              type="date"
              value={values.dueDate}
              min={todayDateKey()}
              onChange={(e) => setField("dueDate", e.target.value)}
              aria-invalid={errors.dueDate ? true : undefined}
              aria-describedby={describedBy("dueDate", errors.dueDate)}
            />
          </FormField>
          <FormField id="dueTime" label="Due time" error={errors.dueTime}>
            <Input
              id="dueTime"
              type="time"
              value={values.dueTime}
              onChange={(e) => setField("dueTime", e.target.value)}
              aria-invalid={errors.dueTime ? true : undefined}
              aria-describedby={describedBy("dueTime", errors.dueTime)}
            />
          </FormField>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">Optional. Times are in Manila time (UTC+8).</p>
      </fieldset>

      {submitError && (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{submitError}</span>
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting || employees.status === "loading"}>
          {submitting && <Loader2 className="animate-spin" aria-hidden />}
          {submitting ? "Creating…" : "Create task"}
        </Button>
      </div>
    </form>
  )
}
