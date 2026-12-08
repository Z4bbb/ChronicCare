import type { ReactNode } from "react"
import { Link } from "react-router-dom"
import { Badge } from "@/components/ui/badge"
import type { PatientRow } from "@/lib/patients"
import { PatientStatusBadge as StatusBadge } from "./badges"

const MAX_BADGES = 2

function Conditions({ row }: { row: PatientRow }) {
  if (row.conditions.length === 0) return <span className="text-muted-foreground">—</span>
  const shown = row.conditions.slice(0, MAX_BADGES)
  const extra = row.conditions.length - shown.length
  return (
    <div className="flex flex-wrap items-center gap-1">
      {shown.map((c) => (
        <Badge key={c.id} variant="secondary">
          {c.name}
        </Badge>
      ))}
      {extra > 0 && (
        <Badge variant="outline" title={row.conditions.slice(MAX_BADGES).map((c) => c.name).join(", ")}>
          +{extra}
        </Badge>
      )}
    </div>
  )
}

function Coordinator({ row }: { row: PatientRow }) {
  if (row.coordinators.length > 0) return <>{row.coordinators.join(", ")}</>
  if (row.coordinatorUnknown) return <span className="text-muted-foreground">Assigned</span>
  return <span className="text-muted-foreground">Unassigned</span>
}

function PatientLink({ row }: { row: PatientRow }) {
  return (
    <Link to={`/patients/${row.id}`} className="rounded-sm hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
      {fullName(row)}
    </Link>
  )
}

const fullName = (r: PatientRow) => `${r.firstName} ${r.lastName}`.trim()
const contact = (r: PatientRow): ReactNode => r.contactNumber?.trim() || <span className="text-muted-foreground">—</span>

export function PatientList({ rows }: { rows: PatientRow[] }) {
  return (
    <>
      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th scope="col" className="px-4 py-2.5 font-medium">Patient</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Code</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Contact</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Conditions</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Care coordinator</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-muted/40">
                <td className="px-4 py-3 font-medium">
                  <PatientLink row={r} />
                </td>
                <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{r.patientCode}</td>
                <td className="px-4 py-3">{contact(r)}</td>
                <td className="px-4 py-3"><Conditions row={r} /></td>
                <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                <td className="px-4 py-3"><Coordinator row={r} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium"><PatientLink row={r} /></p>
                <p className="font-mono text-xs text-muted-foreground">{r.patientCode}</p>
              </div>
              <StatusBadge status={r.status} />
            </div>
            <Conditions row={r} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-muted-foreground">Contact</dt>
              <dd>{contact(r)}</dd>
              <dt className="text-muted-foreground">Coordinator</dt>
              <dd><Coordinator row={r} /></dd>
            </dl>
          </li>
        ))}
      </ul>
    </>
  )
}
