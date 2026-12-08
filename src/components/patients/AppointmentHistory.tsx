import { useState } from "react"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { formatDateTime, humanize } from "@/lib/datetime"
import { fetchAppointments } from "@/lib/patientDetail"
import { AppointmentStatusBadge } from "./badges"
import { HistorySection } from "./HistorySection"

export function AppointmentHistory({ patientId }: { patientId: string }) {
  const [page, setPage] = useState(0)
  const state = useAsyncResult(`${patientId}:${page}`, () => fetchAppointments(patientId, page))
  return (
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
        </div>
      )}
    />
  )
}
