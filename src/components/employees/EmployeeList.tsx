import { EmployeeStatusBadge, RoleBadge } from "@/components/employees/EmployeeBadges"
import { Button } from "@/components/ui/button"
import { formatDate } from "@/lib/datetime"
import { openTaskCount, type EmployeeRow, type EmployeeWorkload } from "@/lib/employees"

interface Props {
  rows: EmployeeRow[]
  workloads: Map<string, EmployeeWorkload>
  workloadsFailed: boolean
  currentUserId: string | null
  onSelect: (id: string) => void
}

const dash = <span className="text-muted-foreground">—</span>

function Workload({ w, failed }: { w: EmployeeWorkload | undefined; failed: boolean }) {
  if (!w) return failed ? <span className="text-xs text-muted-foreground">Unavailable</span> : dash
  return (
    <span className="text-xs text-muted-foreground">
      {w.activePatients} patients · {openTaskCount(w)} open tasks
      {w.overdueTasks > 0 && <span className="font-medium text-destructive"> ({w.overdueTasks} overdue)</span>} ·{" "}
      {w.upcomingAppointments} upcoming appts
    </span>
  )
}

function Name({ row, isYou }: { row: EmployeeRow; isYou: boolean }) {
  return (
    <div className="min-w-0">
      <p className="font-medium">
        {row.fullName}
        {isYou && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
      </p>
      <p className="text-xs break-all text-muted-foreground">{row.email ?? "No email on file"}</p>
    </div>
  )
}

export function EmployeeList({ rows, workloads, workloadsFailed, currentUserId, onSelect }: Props) {
  return (
    <>
      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th scope="col" className="px-4 py-2.5 font-medium">Employee</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Role</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Workload</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Created</th>
              <th scope="col" className="px-4 py-2.5 font-medium"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} className={r.isActive ? "" : "opacity-75"}>
                <td className="px-4 py-3"><Name row={r} isYou={r.id === currentUserId} /></td>
                <td className="px-4 py-3"><RoleBadge role={r.role} /></td>
                <td className="px-4 py-3"><EmployeeStatusBadge isActive={r.isActive} /></td>
                <td className="px-4 py-3"><Workload w={workloads.get(r.id)} failed={workloadsFailed} /></td>
                <td className="px-4 py-3 whitespace-nowrap">{formatDate(r.createdAt) || dash}</td>
                <td className="px-4 py-3 text-right">
                  <Button type="button" variant="outline" size="sm" onClick={() => onSelect(r.id)} aria-label={`View ${r.fullName}`}>
                    View
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y md:hidden">
        {rows.map((r) => (
          <li key={r.id} className={`flex flex-col gap-2 px-4 py-3 ${r.isActive ? "" : "opacity-75"}`}>
            <div className="flex items-start justify-between gap-2">
              <Name row={r} isYou={r.id === currentUserId} />
              <Button type="button" variant="outline" size="sm" onClick={() => onSelect(r.id)} aria-label={`View ${r.fullName}`}>
                View
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <RoleBadge role={r.role} />
              <EmployeeStatusBadge isActive={r.isActive} />
            </div>
            <Workload w={workloads.get(r.id)} failed={workloadsFailed} />
          </li>
        ))}
      </ul>
    </>
  )
}
