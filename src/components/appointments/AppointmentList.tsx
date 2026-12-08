import type { ReactNode } from "react"
import { Link } from "react-router-dom"
import type { AppointmentRow } from "@/lib/appointments"
import { formatDateTime, humanize } from "@/lib/datetime"
import { AppointmentStatusBadge } from "@/components/patients/badges"

const dash = <span className="text-muted-foreground">—</span>
const linkClass = "rounded-sm hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

function PatientCell({ row }: { row: AppointmentRow }) {
  if (!row.patient) return <span className="text-muted-foreground">Patient unavailable</span>
  return (
    <div className="min-w-0">
      <Link to={`/patients/${row.patient.id}`} className={`${linkClass} font-medium`}>
        {row.patient.name || row.patient.code}
      </Link>
      <p className="font-mono text-xs text-muted-foreground">{row.patient.code}</p>
    </div>
  )
}

function Employee({ row }: { row: AppointmentRow }): ReactNode {
  if (row.employeeName) return row.employeeName
  return <span className="text-muted-foreground">{row.employeeUnknown ? "Assigned" : "Unassigned"}</span>
}

const typeLabel = (r: AppointmentRow) => (r.type?.trim() ? humanize(r.type) : "Appointment")
const when = (r: AppointmentRow): ReactNode => formatDateTime(r.date) || dash

export function AppointmentList({ rows }: { rows: AppointmentRow[] }) {
  return (
    <>
      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th scope="col" className="px-4 py-2.5 font-medium">Date and time</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Patient</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Type</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Assigned employee</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 whitespace-nowrap">{when(r)}</td>
                <td className="px-4 py-3"><PatientCell row={r} /></td>
                <td className="px-4 py-3">{typeLabel(r)}</td>
                <td className="px-4 py-3"><Employee row={r} /></td>
                <td className="px-4 py-3"><AppointmentStatusBadge status={r.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-1.5 px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <PatientCell row={r} />
              <AppointmentStatusBadge status={r.status} />
            </div>
            <p className="text-sm">{typeLabel(r)}</p>
            <p className="text-xs text-muted-foreground">
              {when(r)} · <Employee row={r} />
            </p>
          </li>
        ))}
      </ul>
    </>
  )
}
