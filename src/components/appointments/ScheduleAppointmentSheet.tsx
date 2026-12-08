import { useEffect, useRef, useState, type FormEvent } from "react"
import { CircleAlert, Loader2 } from "lucide-react"
import { FormField } from "@/components/patients/FormField"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import {
  MAX_NOTES_LENGTH,
  MAX_TYPE_LENGTH,
  ScheduleError,
  fetchActiveCoordinatorId,
  fetchAppointmentTypeSuggestions,
  fetchPatientOption,
  fetchSchedulablePatients,
  manilaInstant,
  scheduleAppointment,
  todayDateKey,
  validateSchedule,
  type ScheduleErrors,
  type ScheduleField,
  type ScheduleFormValues,
} from "@/lib/appointmentScheduling"
import { formatDateTime } from "@/lib/datetime"
import { fetchCoordinatorOptions } from "@/lib/patients"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive disabled:opacity-50 dark:bg-input/30"

const FIELD_ORDER: ScheduleField[] = ["patientId", "appointmentType", "date", "time", "notes"]
const GENERIC = "We couldn't schedule the appointment. Please try again."
// Matches the ids FormField renders for its error text.
const describedBy = (id: string, error?: string) => (error ? `${id}-error` : undefined)

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** When set, the patient is fixed (patient details entry point) and not selectable. */
  fixedPatientId?: string
  /** Called after the database accepted the appointment; the caller refreshes its data. */
  onScheduled: (message: string) => void
}

/** Owner/manager only: the caller must not render this for employees. The RPC enforces it too. */
export function ScheduleAppointmentSheet({ open, onOpenChange, fixedPatientId, onScheduled }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="overflow-y-auto data-[side=right]:sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Schedule appointment</SheetTitle>
          <SheetDescription>The appointment is created as scheduled and recorded in the patient's activity.</SheetDescription>
        </SheetHeader>
        {/* Mounted only while open, so the form starts fresh each time. */}
        <ScheduleForm
          fixedPatientId={fixedPatientId}
          onCancel={() => onOpenChange(false)}
          onScheduled={(message) => {
            onOpenChange(false)
            onScheduled(message)
          }}
        />
      </SheetContent>
    </Sheet>
  )
}

interface FormProps {
  fixedPatientId?: string
  onCancel: () => void
  onScheduled: (message: string) => void
}

function ScheduleForm({ fixedPatientId, onCancel, onScheduled }: FormProps) {
  const [values, setValues] = useState<ScheduleFormValues>({
    patientId: fixedPatientId ?? "",
    employeeId: "",
    appointmentType: "",
    date: "",
    time: "",
    notes: "",
  })
  const [errors, setErrors] = useState<ScheduleErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false) // blocks a second submit fired before React re-renders
  const employeeTouched = useRef(false) // once the user picks an employee, never overwrite it

  const [patientLabel, setPatientLabel] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const search = useDebouncedValue(searchInput, 300).trim()

  const fixedPatient = useAsyncResult(`fixed:${fixedPatientId ?? ""}`, () =>
    fixedPatientId ? fetchPatientOption(fixedPatientId) : Promise.resolve(null)
  )
  const patientResults = useAsyncResult(`patients:${values.patientId ? "selected" : search}`, () =>
    values.patientId || fixedPatientId ? Promise.resolve([]) : fetchSchedulablePatients(search)
  )
  const [employeeAttempt, setEmployeeAttempt] = useState(0)
  const employees = useAsyncResult(`employees:${employeeAttempt}`, fetchCoordinatorOptions)
  const types = useAsyncResult("types", fetchAppointmentTypeSuggestions)

  // Suggest the patient's active coordinator, unless the user already chose someone.
  const { patientId } = values
  useEffect(() => {
    if (!patientId) return
    let cancelled = false
    fetchActiveCoordinatorId(patientId)
      .then((id) => {
        if (!cancelled && id && !employeeTouched.current) setValues((v) => ({ ...v, employeeId: id }))
      })
      .catch(() => undefined) // a missing suggestion never blocks scheduling
    return () => {
      cancelled = true
    }
  }, [patientId])

  // The suggested coordinator may no longer be an active employee; only list members are submitted.
  const employeeOptions = employees.status === "ready" ? employees.data : []
  const employeeValue = employeeOptions.some((o) => o.id === values.employeeId) ? values.employeeId : ""

  function setField<K extends keyof ScheduleFormValues>(key: K, value: ScheduleFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => (key in e ? { ...e, [key]: undefined } : e))
  }

  function choosePatient(id: string, label: string) {
    employeeTouched.current = false
    setPatientLabel(label)
    setValues((v) => ({ ...v, patientId: id, employeeId: "" }))
    setErrors((e) => ({ ...e, patientId: undefined }))
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (submittingRef.current) return

    const found = validateSchedule(values)
    setErrors(found)
    setSubmitError(null)
    const first = FIELD_ORDER.find((f) => found[f])
    if (first) {
      document.getElementById(first === "patientId" ? "patient-search" : first)?.focus()
      return
    }

    submittingRef.current = true
    setSubmitting(true)
    try {
      await scheduleAppointment({ ...values, employeeId: employeeValue })
      const when = formatDateTime(manilaInstant(values.date, values.time)?.toISOString())
      onScheduled(`Appointment scheduled${when ? ` for ${when}` : ""}.`)
    } catch (e) {
      setSubmitError(e instanceof ScheduleError ? e.message : GENERIC)
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const selectedLabel = fixedPatientId
    ? fixedPatient.status === "ready"
      ? (fixedPatient.data?.label ?? "Patient unavailable")
      : "Loading patient…"
    : patientLabel

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 px-4 pb-4">
      <fieldset disabled={submitting} className="flex min-w-0 flex-col gap-4">
        {/* Patient */}
        <FormField id="patient-search" label="Patient" required error={errors.patientId}>
          {values.patientId ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-sm">
              <span className="min-w-0 truncate">{selectedLabel}</span>
              {!fixedPatientId && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setValues((v) => ({ ...v, patientId: "", employeeId: "" }))}>
                  Change
                </Button>
              )}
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
                aria-invalid={errors.patientId ? true : undefined}
                aria-describedby={describedBy("patient-search", errors.patientId)}
              />
              <div className="max-h-48 overflow-y-auto rounded-lg border">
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
                          onClick={() => choosePatient(o.id, o.label)}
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

        {/* Employee */}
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
                Couldn't load employees. You can still schedule without one.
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
              hint={employeeOptions.length === 0 ? "No active employees are available." : "Optional. Defaults to the patient's coordinator."}
            >
              <select
                id="employeeId"
                className={selectClass}
                value={employeeValue}
                onChange={(e) => {
                  employeeTouched.current = true
                  setField("employeeId", e.target.value)
                }}
              >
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

        {/* Type */}
        <FormField id="appointmentType" label="Appointment type" required error={errors.appointmentType}>
          <Input
            id="appointmentType"
            value={values.appointmentType}
            onChange={(e) => setField("appointmentType", e.target.value)}
            list="appointment-type-suggestions"
            maxLength={MAX_TYPE_LENGTH}
            autoComplete="off"
            aria-invalid={errors.appointmentType ? true : undefined}
            aria-describedby={describedBy("appointmentType", errors.appointmentType)}
          />
          <datalist id="appointment-type-suggestions">
            {(types.status === "ready" ? types.data : []).map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </FormField>

        {/* Date and time (Manila) */}
        <div className="grid grid-cols-2 gap-3">
          <FormField id="date" label="Date" required error={errors.date}>
            <Input
              id="date"
              type="date"
              value={values.date}
              min={todayDateKey()}
              onChange={(e) => setField("date", e.target.value)}
              aria-invalid={errors.date ? true : undefined}
              aria-describedby={describedBy("date", errors.date)}
            />
          </FormField>
          <FormField id="time" label="Time" required error={errors.time}>
            <Input
              id="time"
              type="time"
              value={values.time}
              onChange={(e) => setField("time", e.target.value)}
              aria-invalid={errors.time ? true : undefined}
              aria-describedby={describedBy("time", errors.time)}
            />
          </FormField>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">Times are in Manila time (UTC+8).</p>

        {/* Notes */}
        <FormField id="notes" label="Notes" error={errors.notes}>
          <Textarea
            id="notes"
            value={values.notes}
            onChange={(e) => setField("notes", e.target.value)}
            maxLength={MAX_NOTES_LENGTH}
            rows={3}
            aria-invalid={errors.notes ? true : undefined}
            aria-describedby={describedBy("notes", errors.notes)}
          />
        </FormField>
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
          {submitting ? "Scheduling…" : "Schedule appointment"}
        </Button>
      </div>
    </form>
  )
}
