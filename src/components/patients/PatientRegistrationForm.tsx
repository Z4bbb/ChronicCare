import { useEffect, useRef, useState, type FormEvent } from "react"
import { useNavigate } from "react-router-dom"
import { CircleAlert, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { todayDateKey } from "@/lib/datetime"
import { fetchConditionOptions, fetchCoordinatorOptions } from "@/lib/patients"
import {
  EMPTY_FORM_VALUES,
  RegistrationError,
  registerPatient,
  validateRegistration,
  type RegistrationErrors,
  type RegistrationField,
  type RegistrationFormValues,
} from "@/lib/patientRegistration"
import { ConditionPicker } from "./ConditionPicker"
import { FormField } from "./FormField"

const FIELD_ORDER: RegistrationField[] = ["firstName", "lastName", "dateOfBirth", "email", "enrollmentDate", "coordinatorId"]

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 disabled:opacity-50 dark:bg-input/30"
// Matches the ids FormField renders for its error / hint text.
const describedBy = (id: string, error?: string, hint?: string) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined

const CONFIRM_DISCARD = "You have unsaved changes. Discard them and leave this page?"

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

export function PatientRegistrationForm() {
  const navigate = useNavigate()
  // Enrollment date starts as today (Manila); the patient code is assigned by the database.
  const [initial] = useState<RegistrationFormValues>(() => ({ ...EMPTY_FORM_VALUES, enrollmentDate: todayDateKey() }))
  const [values, setValues] = useState<RegistrationFormValues>(initial)
  const [errors, setErrors] = useState<RegistrationErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false) // blocks a second submit fired before React re-renders
  const savedRef = useRef(false)

  const [conditionAttempt, setConditionAttempt] = useState(0)
  const conditions = useAsyncResult(`conditions:${conditionAttempt}`, fetchConditionOptions)

  // Optional. A failed load never blocks registration; coordinatorId lives in the form
  // values, so a retry keeps whatever was already selected.
  const [coordinatorAttempt, setCoordinatorAttempt] = useState(0)
  const coordinators = useAsyncResult(`coordinators:${coordinatorAttempt}`, fetchCoordinatorOptions)

  const dirty = JSON.stringify(values) !== JSON.stringify(initial)

  // Warn on tab close / reload while there are unsaved changes.
  useEffect(() => {
    if (!dirty || savedRef.current) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  function setField<K extends keyof RegistrationFormValues>(key: K, value: RegistrationFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }))
    if (key in errors) setErrors((e) => ({ ...e, [key]: undefined }))
  }

  function handleCancel() {
    if (dirty && !window.confirm(CONFIRM_DISCARD)) return
    navigate("/patients")
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (submittingRef.current) return

    const found = validateRegistration(values)
    // If the list loaded and no longer contains the chosen coordinator, ask for a new choice
    // instead of silently dropping it (or sending an id the list says is gone).
    if (
      values.coordinatorId &&
      coordinators.status === "ready" &&
      !coordinators.data.some((c) => c.id === values.coordinatorId)
    ) {
      found.coordinatorId = "The selected care coordinator is no longer available. Please choose another coordinator."
    }
    setErrors(found)
    const first = FIELD_ORDER.find((f) => found[f])
    if (first) {
      document.getElementById(first)?.focus()
      return
    }

    submittingRef.current = true
    setSubmitting(true)
    setSubmitError(null)
    try {
      const created = await registerPatient(values)
      savedRef.current = true
      navigate(`/patients/${created.id}`, { replace: true })
    } catch (err) {
      setSubmitError(err instanceof RegistrationError ? err.message : "We couldn't register the patient. Please try again.")
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  const field = (id: RegistrationField, hint?: string) => ({
    id,
    "aria-invalid": errors[id] ? true : undefined,
    "aria-describedby": describedBy(id, errors[id], hint),
  })

  return (
    <form onSubmit={handleSubmit} noValidate className="flex max-w-3xl flex-col gap-4">
      {submitError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{submitError}</span>
        </div>
      )}

      {/* A disabled fieldset disables every control inside it while saving. */}
      <fieldset disabled={submitting} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
        <Section title="Identity" description="The patient code is assigned automatically when you save.">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="firstName" label="First name" required error={errors.firstName}>
              <Input
                {...field("firstName")}
                value={values.firstName}
                onChange={(e) => setField("firstName", e.target.value)}
                autoComplete="off"
                maxLength={100}
              />
            </FormField>
            <FormField id="lastName" label="Last name" required error={errors.lastName}>
              <Input
                {...field("lastName")}
                value={values.lastName}
                onChange={(e) => setField("lastName", e.target.value)}
                autoComplete="off"
                maxLength={100}
              />
            </FormField>
          </div>
        </Section>

        <Section title="Personal and contact information">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="dateOfBirth" label="Date of birth" error={errors.dateOfBirth}>
              <Input
                {...field("dateOfBirth")}
                type="date"
                max={todayDateKey()}
                value={values.dateOfBirth}
                onChange={(e) => setField("dateOfBirth", e.target.value)}
              />
            </FormField>
            <FormField id="contactNumber" label="Contact number">
              <Input
                id="contactNumber"
                type="tel"
                value={values.contactNumber}
                onChange={(e) => setField("contactNumber", e.target.value)}
                autoComplete="off"
                maxLength={40}
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="email" label="Email" error={errors.email}>
                <Input
                  {...field("email")}
                  type="email"
                  value={values.email}
                  onChange={(e) => setField("email", e.target.value)}
                  autoComplete="off"
                  maxLength={254}
                />
              </FormField>
            </div>
          </div>
        </Section>

        <Section title="Enrollment">
          <div className="sm:max-w-xs">
            <FormField
              id="enrollmentDate"
              label="Enrollment date"
              error={errors.enrollmentDate}
              hint="Leave blank to use today's date."
            >
              <Input
                {...field("enrollmentDate", "Leave blank to use today's date.")}
                type="date"
                value={values.enrollmentDate}
                onChange={(e) => setField("enrollmentDate", e.target.value)}
              />
            </FormField>
          </div>
        </Section>

        <Section title="Care coordinator" description="Optional. The patient is assigned automatically when you register.">
          <div className="sm:max-w-xs">
            {coordinators.status === "loading" && (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Loading coordinators…
              </p>
            )}

            {coordinators.status === "error" && (
              <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
                <span className="flex items-start gap-2">
                  <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  Couldn't load coordinators. You can still register without one.
                </span>
                <Button type="button" variant="outline" size="sm" onClick={() => setCoordinatorAttempt((n) => n + 1)}>
                  Try again
                </Button>
              </div>
            )}

            {coordinators.status === "ready" && coordinators.data.length === 0 && (
              <p className="text-sm text-muted-foreground">No active care coordinators are available.</p>
            )}

            {coordinators.status === "ready" && coordinators.data.length > 0 && (
              <FormField id="coordinatorId" label="Care coordinator" error={errors.coordinatorId}>
                <select
                  {...field("coordinatorId")}
                  className={selectClass}
                  value={
                    coordinators.data.some((c) => c.id === values.coordinatorId) ? values.coordinatorId : ""
                  }
                  onChange={(e) => setField("coordinatorId", e.target.value)}
                >
                  <option value="">No coordinator</option>
                  {coordinators.data.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
          </div>
        </Section>

        <Section title="Medical conditions" description="Select every chronic condition that applies.">
          <ConditionPicker
            state={conditions}
            selectedIds={values.conditionIds}
            onChange={(ids) => setField("conditionIds", ids)}
            onRetry={() => setConditionAttempt((n) => n + 1)}
          />
        </Section>

        <Section title="Notes">
          <FormField id="notes" label="Notes">
            <Textarea
              id="notes"
              value={values.notes}
              onChange={(e) => setField("notes", e.target.value)}
              maxLength={2000}
              rows={4}
            />
          </FormField>
        </Section>
      </fieldset>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={handleCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting && <Loader2 className="animate-spin" aria-hidden />}
          {submitting ? "Registering…" : "Register patient"}
        </Button>
      </div>
    </form>
  )
}
