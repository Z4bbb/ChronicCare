import { useState } from "react"
import { ArrowLeft, CalendarPlus, CircleAlert, CircleCheck } from "lucide-react"
import { Link, useParams } from "react-router-dom"
import { MANAGEMENT_ROLES } from "@/auth/roles"
import { useAuth } from "@/auth/useAuth"
import { ScheduleAppointmentSheet } from "@/components/appointments/ScheduleAppointmentSheet"
import { ActivityTimeline } from "@/components/patients/ActivityTimeline"
import { AppointmentHistory } from "@/components/patients/AppointmentHistory"
import { PatientOverview } from "@/components/patients/PatientOverview"
import { TaskHistory } from "@/components/patients/TaskHistory"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { fetchPatient } from "@/lib/patientDetail"

function BackLink() {
  return (
    <Link to="/patients" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden /> Back to patients
    </Link>
  )
}

export default function PatientDetail() {
  const { id = "" } = useParams()
  const { role } = useAuth()
  const canManageCoordinator = role !== null && MANAGEMENT_ROLES.includes(role)

  // Bumping reloads re-runs the load (and remounts the history sections, so the new
  // activity entry appears). The success notice lives here because that remount clears the sections.
  const [reloads, setReloads] = useState(0)
  const [scheduling, setScheduling] = useState(false)
  const [notice, setNotice] = useState<{ patientId: string; text: string } | null>(null)
  const state = useAsyncResult(`${id}:${reloads}`, () => fetchPatient(id))
  // Narrowed copy for use inside callbacks (TypeScript drops the narrowing there).
  const loadedPatientId = state.status === "ready" ? (state.data?.id ?? null) : null

  return (
    <>
      <BackLink />

      {state.status === "loading" && (
        <div role="status" aria-label="Loading patient" className="space-y-4">
          <div className="h-7 w-1/3 animate-pulse rounded bg-muted" />
          <div className="h-48 animate-pulse rounded-xl bg-muted" />
        </div>
      )}

      {/* A real failure (network, permissions error, ...) is distinct from a missing/inaccessible record. */}
      {state.status === "error" && (
        <Card>
          <CardContent role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Couldn't load this patient. {state.message}</span>
          </CardContent>
        </Card>
      )}

      {state.status === "ready" && state.data === null && (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="font-medium">Patient not found</p>
            <p className="mt-1 text-sm text-muted-foreground">
              This patient doesn't exist or you don't have access to it.
            </p>
          </CardContent>
        </Card>
      )}

      {/* History sections mount (and query) only once the patient record has loaded. */}
      {state.status === "ready" && state.data !== null && (
        <>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold tracking-tight">
                {`${state.data.firstName} ${state.data.lastName}`.trim()}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">Patient code {state.data.patientCode}</p>
            </div>
            {canManageCoordinator && (
              <>
                <Button type="button" onClick={() => setScheduling(true)}>
                  <CalendarPlus aria-hidden /> Schedule appointment
                </Button>
                <ScheduleAppointmentSheet
                  open={scheduling}
                  onOpenChange={setScheduling}
                  fixedPatientId={state.data.id}
                  onScheduled={(text) => {
                    setNotice({ patientId: state.data?.id ?? "", text })
                    setReloads((n) => n + 1) // remounts the appointment history and activity timeline
                  }}
                />
              </>
            )}
          </div>
          {notice?.patientId === state.data.id && (
            <p
              role="status"
              className="mb-4 flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
            >
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span>{notice.text}</span>
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <PatientOverview
                patient={state.data}
                canManageCoordinator={canManageCoordinator}
                onCoordinatorChanged={(text) => {
                  setNotice(loadedPatientId ? { patientId: loadedPatientId, text } : null)
                  setReloads((n) => n + 1)
                }}
              />
            </div>
            <div className="flex flex-col gap-4 lg:col-span-3">
              <AppointmentHistory
                patientId={state.data.id}
                isManagement={canManageCoordinator}
                onUpdated={(text) => {
                  setNotice({ patientId: state.data?.id ?? "", text })
                  setReloads((n) => n + 1) // remounts the appointment history and activity timeline
                }}
              />
              <TaskHistory patientId={state.data.id} />
              <ActivityTimeline patientId={state.data.id} />
            </div>
          </div>
        </>
      )}
    </>
  )
}
