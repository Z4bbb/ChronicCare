import { useState } from "react"
import { AppointmentDetailSheet } from "@/components/appointments/AppointmentDetailSheet"
import { Button } from "@/components/ui/button"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { formatDateTime, humanize } from "@/lib/datetime"
import { fetchAppointments } from "@/lib/patientDetail"
import { AppointmentStatusBadge } from "./badges"
import { HistorySection } from "./HistorySection"

interface Props {
  patientId: string
  isManagement: boolean
  /** Called after an appointment was changed; the page reloads this history and the activity timeline. */
  onUpdated: (message: string) => void
}

export function AppointmentHistory({ patientId, isManagement, onUpdated }: Props) {
  const [page, setPage] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const state = useAsyncResult(`${patientId}:${page}`, () => fetchAppointments(patientId, page))
  return (
    <>
    <AppointmentDetailSheet
      open={selectedId !== null}
      appointmentId={selectedId}
      isManagement={isManagement}
      onOpenChange={(open) => {
        if (!open) setSelectedId(null)
      }}
      onUpdated={onUpdated}
    />
    <HistorySection
      title="Appointments"
      description="Newest first. Shows the appointments you have access to."
      state={state}
      emptyText="No appointments to show."
      onPageChange={setPage}
      getKey={(a) => a.id}
      renderItem={(a) => (
        <div className="flex flex-col gap-1">
          <div className="flex items-start justify-between gap-2">
            <p className="font-medium">{a.type ? humanize(a.type) : "Appointment"}</p>
            <AppointmentStatusBadge status={a.status} />
          </div>
          <p className="text-xs text-muted-foreground">
            {formatDateTime(a.date) || "No date"} · {a.employeeName ?? "Employee unavailable"}
          </p>
          {a.notes?.trim() && <p className="text-sm whitespace-pre-line">{a.notes.trim()}</p>}
          <Button type="button" variant="outline" size="sm" className="mt-1 self-start" onClick={() => setSelectedId(a.id)}>
            Details
          </Button>
        </div>
      )}
    />
    </>
  )
}
