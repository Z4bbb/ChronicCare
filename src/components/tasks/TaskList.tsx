import type { ReactNode } from "react"
import { Link } from "react-router-dom"
import { TaskPriorityBadge, TaskStatusBadge } from "@/components/patients/badges"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatDateTime } from "@/lib/datetime"
import { taskDueState, type TaskRow } from "@/lib/tasks"

const dash = <span className="text-muted-foreground">—</span>
const linkClass = "rounded-sm hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

function Title({ row, closed }: { row: TaskRow; closed: boolean }) {
  return (
    <div className="min-w-0">
      <p className={`font-medium ${closed ? "text-muted-foreground" : ""} ${row.status === "cancelled" ? "line-through" : ""}`}>
        {row.title}
      </p>
      {row.description && <p className="line-clamp-2 text-xs text-muted-foreground">{row.description}</p>}
    </div>
  )
}

function PatientCell({ row }: { row: TaskRow }) {
  if (!row.patient) return dash
  return (
    <div className="min-w-0">
      <Link to={`/patients/${row.patient.id}`} className={`${linkClass} font-medium`}>
        {row.patient.name || row.patient.code}
      </Link>
      <p className="font-mono text-xs text-muted-foreground">{row.patient.code}</p>
    </div>
  )
}

function Assignee({ row }: { row: TaskRow }): ReactNode {
  if (row.assigneeName) return row.assigneeName
  return <span className="text-muted-foreground">{row.assigneeUnknown ? "Assigned" : "Unassigned"}</span>
}

/** Due date plus, for open tasks, an explicit Overdue / Upcoming marker (colour is never the only cue). */
function Due({ row }: { row: TaskRow }) {
  const state = taskDueState(row.status, row.dueDate)
  const when = formatDateTime(row.dueDate)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={state === "overdue" ? "font-medium text-destructive" : state === "upcoming" ? "" : "text-muted-foreground"}>
        {when || "No due date"}
      </span>
      {state === "overdue" && <Badge variant="destructive">Overdue</Badge>}
      {state === "upcoming" && <Badge variant="secondary">Upcoming</Badge>}
    </div>
  )
}

const closedRow = (r: TaskRow) => r.status === "completed" || r.status === "cancelled"
const rowClass = (r: TaskRow) =>
  taskDueState(r.status, r.dueDate) === "overdue" ? "border-l-2 border-l-destructive bg-destructive/5" : closedRow(r) ? "opacity-75" : ""

export function TaskList({ rows, onSelect }: { rows: TaskRow[]; onSelect: (id: string) => void }) {
  return (
    <>
      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th scope="col" className="px-4 py-2.5 font-medium">Task</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Patient</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Assigned to</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Due</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Priority</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
              <th scope="col" className="px-4 py-2.5 font-medium"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} className={rowClass(r)}>
                <td className="max-w-sm px-4 py-3"><Title row={r} closed={closedRow(r)} /></td>
                <td className="px-4 py-3"><PatientCell row={r} /></td>
                <td className="px-4 py-3"><Assignee row={r} /></td>
                <td className="px-4 py-3"><Due row={r} /></td>
                <td className="px-4 py-3"><TaskPriorityBadge priority={r.priority} /></td>
                <td className="px-4 py-3"><TaskStatusBadge status={r.status} /></td>
                <td className="px-4 py-3 text-right">
                  <Button type="button" variant="outline" size="sm" onClick={() => onSelect(r.id)}>
                    Details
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
          <li key={r.id} className={`flex flex-col gap-1.5 px-4 py-3 ${rowClass(r)}`}>
            <div className="flex items-start justify-between gap-2">
              <Title row={r} closed={closedRow(r)} />
              <TaskStatusBadge status={r.status} />
            </div>
            <Due row={r} />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <TaskPriorityBadge priority={r.priority} />
              <span><Assignee row={r} /></span>
              {r.patient && (
                <Link to={`/patients/${r.patient.id}`} className={linkClass}>
                  {r.patient.name || r.patient.code}
                </Link>
              )}
            </div>
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onSelect(r.id)}>
              Details
            </Button>
          </li>
        ))}
      </ul>
    </>
  )
}
