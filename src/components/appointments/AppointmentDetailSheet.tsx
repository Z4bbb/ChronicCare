import { useRef, useState, type FormEvent, type ReactNode } from "react"
import { CircleAlert, Loader2 } from "lucide-react"
import { Link } from "react-router-dom"
import { FormField } from "@/components/patients/FormField"
import { AppointmentStatusBadge } from "@/components/patients/badges"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { MAX_NOTES_LENGTH, MAX_TYPE_LENGTH, fetchAppointmentTypeSuggestions, todayDateKey } from "@/lib/appointmentScheduling"
import {
  AppointmentUpdateError,
  buildPatch,
  canEditDetails,
  canReopen,
  fetchAppointmentDetail,
  initialEditValues,
  isUpcoming,
  quickStatusActions,
  updateAppointment,
  validateEdit,
  type AppointmentDetail,
  type AppointmentStatus,
  type EditErrors,
  type EditField,
  type EditValues,
} from "@/lib/appointmentUpdates"
import { formatDateTime, humanize } from "@/lib/datetime"
import { fetchCoordinatorOptions } from "@/lib/patients"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
const GENERIC = "We couldn't update the appointment. Please try again."
const FIELD_ORDER: EditField[] = ["appointmentType", "date", "time", "notes"]
const describedBy = (id: string, error?: string) => (error ? `${id}-error` : undefined)

const STATUS_ACTIONS: Record<AppointmentStatus, { label: string; message: string; confirm?: string }> = {
  scheduled: { label: "Reopen", message: "Appointment reopened." },
  completed: { label: "Mark completed", message: "Appointment marked as completed." },
  missed: {
    label: "Mark missed",
    message: "Appointment marked as missed.",
    confirm: "Mark this appointment as missed?",
  },
  cancelled: {
    label: "Cancel appointment",
    message: "Appointment cancelled.",
    confirm: "Cancel this appointment? It will stay in the history as cancelled.",
  },
}

interface Props {
  open: boolean
  /** The appointment to show; the sheet stays closed while null. */
  appointmentId: string | null
  isManagement: boolean
  onOpenChange: (open: boolean) => void
  /** Called after the database accepted a change; the caller refreshes its data. */
  onUpdated: (message: string) => void
}

export function AppointmentDetailSheet({ open, appointmentId, isManagement, onOpenChange, onUpdated }: Props) {
  return (
    <Sheet open={open && appointmentId !== null} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto data-[side=right]:sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Appointment</SheetTitle>
          <SheetDescription>
            {isManagement ? "View, edit, reschedule or change the status." : "View and update the status or notes."}
          </SheetDescription>
        </SheetHeader>
        {/* Mounted only while open, so each opening starts from fresh data. */}
        {appointmentId && (
          <DetailBody
            key={appointmentId}
            appointmentId={appointmentId}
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

interface BodyProps {
  appointmentId: string
  isManagement: boolean
  onClose: () => void
  onUpdated: (message: string) => void
}

function DetailBody({ appointmentId, isManagement, onClose, onUpdated }: BodyProps) {
  const [attempt, setAttempt] = useState(0)
  const state = useAsyncResult(`detail:${appointmentId}:${attempt}`, () => fetchAppointmentDetail(appointmentId))
  const [mode, setMode] = useState<"view" | "edit" | "reopen">("view")
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false) // blocks a second request fired before React re-renders
  const [error, setError] = useState<string | null>(null)

  async function run(patch: Record<string, unknown>, successMessage: string) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      await updateAppointment(appointmentId, patch)
      onUpdated(successMessage)
    } catch (e) {
      setError(e instanceof AppointmentUpdateError ? e.message : GENERIC)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  if (state.status === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 px-4 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Loading appointment…
      </p>
    )
  }

  if (state.status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 px-4 text-sm text-destructive">
        <span className="flex items-start gap-2">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Couldn't load this appointment. {state.message}
        </span>
        <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </div>
    )
  }

  const a = state.data
  if (a === null) {
    return (
      <div className="flex flex-col gap-3 px-4 text-sm">
        <p className="font-medium">Appointment not found</p>
        <p className="text-muted-foreground">It doesn't exist or you don't have access to it.</p>
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={onClose}>
          Close
        </Button>
      </div>
    )
  }

  if (mode !== "view") {
    return (
      <EditForm
        appointment={a}
        isManagement={isManagement}
        reopen={mode === "reopen"}
        busy={busy}
        error={error}
        onCancel={() => {
          setError(null)
          setMode("view")
        }}
        onSave={(patch) => {
          const message =
            mode === "reopen"
              ? "Appointment reopened."
              : "appointment_date" in patch
                ? "Appointment rescheduled."
                : "Appointment updated."
          void run(patch, message)
        }}
      />
    )
  }

  const quick = quickStatusActions(isManagement, a.status)
  const editable = canEditDetails(isManagement, a.status)
  const reopenable = canReopen(isManagement, a.status)
  const upcoming = isUpcoming(a.date)

  return (
    <div className="flex flex-col gap-4 px-4 pb-4">
      <dl className="grid gap-4 sm:grid-cols-2">
        <Field label="Patient">
          {a.patient ? (
            <>
              <Link to={`/patients/${a.patient.id}`} className="font-medium hover:underline">
                {a.patient.name || a.patient.code}
              </Link>
              <p className="font-mono text-xs text-muted-foreground">{a.patient.code}</p>
            </>
          ) : (
            <span className="text-muted-foreground">Patient unavailable</span>
          )}
        </Field>
        <Field label="Status">
          <AppointmentStatusBadge status={a.status} />
        </Field>
        <Field label="Type">{a.type?.trim() ? humanize(a.type) : "Appointment"}</Field>
        <Field label="Date and time (Manila)">
          {formatDateTime(a.date) || <span className="text-muted-foreground">—</span>}
        </Field>
        <Field label="Assigned employee">
          {a.employeeName ?? <span className="text-muted-foreground">{a.employeeId ? "Assigned" : "Unassigned"}</span>}
        </Field>
        <div className="sm:col-span-2">
          <Field label="Notes">
            {a.notes?.trim() ? (
              <span className="whitespace-pre-line">{a.notes.trim()}</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </Field>
        </div>
      </dl>

      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </p>
      )}

      {!isManagement && a.status !== "scheduled" && (
        <p className="text-sm text-muted-foreground">
          This appointment is {a.status}. Only a manager can change it.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {quick.map((status) => {
          const action = STATUS_ACTIONS[status]
          // Missed is only valid once the appointment time has passed.
          const notYet = status === "missed" && upcoming
          return (
            <Button
              key={status}
              type="button"
              size="sm"
              variant={status === "completed" ? "default" : "outline"}
              disabled={busy || notYet}
              title={notYet ? "Available after the appointment time" : undefined}
              onClick={() => {
                if (action.confirm && !window.confirm(action.confirm)) return
                void run({ status }, action.message)
              }}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {action.label}
            </Button>
          )
        })}
        {editable && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setMode("edit")}>
            {isManagement ? "Edit or reschedule" : "Edit notes"}
          </Button>
        )}
        {reopenable && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setMode("reopen")}>
            Reopen…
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
  appointment: AppointmentDetail
  isManagement: boolean
  reopen: boolean
  busy: boolean
  error: string | null
  onCancel: () => void
  onSave: (patch: Record<string, unknown>) => void
}

function EditForm({ appointment, isManagement, reopen, busy, error, onCancel, onSave }: EditProps) {
  const [values, setValues] = useState<EditValues>(() => initialEditValues(appointment))
  const [errors, setErrors] = useState<EditErrors>({})
  const [formError, setFormError] = useState<string | null>(null)

  const employees = useAsyncResult(`edit-employees:${isManagement}`, () =>
    isManagement ? fetchCoordinatorOptions() : Promise.resolve([])
  )
  const types = useAsyncResult(`edit-types:${isManagement}`, () =>
    isManagement ? fetchAppointmentTypeSuggestions() : Promise.resolve([])
  )

  // The current employee may no longer be an active employee; keep them selectable so the form doesn't silently unassign.
  const baseOptions = employees.status === "ready" ? employees.data : []
  const currentMissing =
    appointment.employeeId !== null && !baseOptions.some((o) => o.id === appointment.employeeId)
  const employeeOptions = currentMissing
    ? [{ id: appointment.employeeId as string, label: `${appointment.employeeName ?? "Current employee"} (inactive)` }, ...baseOptions]
    : baseOptions

  function setField<K extends keyof EditValues>(key: K, value: EditValues[K]) {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => (key in e ? { ...e, [key]: undefined } : e))
    setFormError(null)
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const opts = { isManagement, reopen }
    const found = validateEdit(appointment, values, opts)
    setErrors(found)
    const first = FIELD_ORDER.find((f) => found[f])
    if (first) {
      document.getElementById(`edit-${first}`)?.focus()
      return
    }
    const patch = buildPatch(appointment, values, opts)
    if (Object.keys(patch).length === 0) {
      setFormError("There are no changes to save.")
      return
    }
    setFormError(null)
    onSave(patch)
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 px-4 pb-4">
      {reopen && (
        <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          Reopening sets this appointment back to scheduled. Choose a new time in the future.
        </p>
      )}
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
        {isManagement && (
          <>
            <FormField id="edit-appointmentType" label="Appointment type" required error={errors.appointmentType}>
              <Input
                id="edit-appointmentType"
                value={values.appointmentType}
                onChange={(e) => setField("appointmentType", e.target.value)}
                list="edit-appointment-type-suggestions"
                maxLength={MAX_TYPE_LENGTH}
                autoComplete="off"
                aria-invalid={errors.appointmentType ? true : undefined}
                aria-describedby={describedBy("edit-appointmentType", errors.appointmentType)}
              />
              <datalist id="edit-appointment-type-suggestions">
                {(types.status === "ready" ? types.data : []).map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </FormField>

            <div className="grid grid-cols-2 gap-3">
              <FormField id="edit-date" label="Date" required error={errors.date}>
                <Input
                  id="edit-date"
                  type="date"
                  value={values.date}
                  min={todayDateKey()}
                  onChange={(e) => setField("date", e.target.value)}
                  aria-invalid={errors.date ? true : undefined}
                  aria-describedby={describedBy("edit-date", errors.date)}
                />
              </FormField>
              <FormField id="edit-time" label="Time" required error={errors.time}>
                <Input
                  id="edit-time"
                  type="time"
                  value={values.time}
                  onChange={(e) => setField("time", e.target.value)}
                  aria-invalid={errors.time ? true : undefined}
                  aria-describedby={describedBy("edit-time", errors.time)}
                />
              </FormField>
            </div>
            <p className="-mt-2 text-xs text-muted-foreground">Times are in Manila time (UTC+8).</p>

            <FormField
              id="edit-employee"
              label="Assigned employee"
              hint={employees.status === "error" ? "Couldn't load employees; the current assignment is kept." : undefined}
            >
              <select
                id="edit-employee"
                className={selectClass}
                value={values.employeeId}
                onChange={(e) => setField("employeeId", e.target.value)}
              >
                <option value="">Unassigned</option>
                {employeeOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </FormField>
          </>
        )}

        <FormField id="edit-notes" label="Notes" error={errors.notes}>
          <Textarea
            id="edit-notes"
            value={values.notes}
            onChange={(e) => setField("notes", e.target.value)}
            maxLength={MAX_NOTES_LENGTH}
            rows={4}
            aria-invalid={errors.notes ? true : undefined}
            aria-describedby={describedBy("edit-notes", errors.notes)}
          />
        </FormField>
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
          {busy ? "Saving…" : reopen ? "Reopen appointment" : "Save changes"}
        </Button>
      </div>
    </form>
  )
}
