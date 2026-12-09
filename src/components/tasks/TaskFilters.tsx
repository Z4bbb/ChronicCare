import { Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { humanize } from "@/lib/datetime"
import type { Option } from "@/lib/patients"
import { TASK_DUE_FILTERS, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/tasks"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 sm:w-auto"

interface Props {
  search: string
  onSearchChange: (value: string) => void
  patient: string
  onPatientChange: (value: string) => void
  status: string
  onStatusChange: (value: string) => void
  priority: string
  onPriorityChange: (value: string) => void
  due: string
  onDueChange: (value: string) => void
  dateFrom: string
  onDateFromChange: (value: string) => void
  dateTo: string
  onDateToChange: (value: string) => void
  /** Omit for roles that must not see the employee filter. */
  employee?: { value: string; onChange: (value: string) => void; options: Option[] }
  rangeError?: string
  hasFilters: boolean
  onClear: () => void
}

export function TaskFilters(p: Props) {
  return (
    <div className="mb-4 flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative w-full sm:max-w-xs sm:flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={p.search}
            onChange={(e) => p.onSearchChange(e.target.value)}
            placeholder="Search task title or description"
            aria-label="Search tasks by title or description"
            maxLength={100}
            className="pl-8"
          />
        </div>
        <Input
          type="search"
          value={p.patient}
          onChange={(e) => p.onPatientChange(e.target.value)}
          placeholder="Patient name or code"
          aria-label="Filter by patient name or code"
          maxLength={100}
          className="sm:w-48"
        />
        <select className={selectClass} value={p.status} onChange={(e) => p.onStatusChange(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option>
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </select>
        <select className={selectClass} value={p.priority} onChange={(e) => p.onPriorityChange(e.target.value)} aria-label="Filter by priority">
          <option value="">All priorities</option>
          {TASK_PRIORITIES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </select>
        <select className={selectClass} value={p.due} onChange={(e) => p.onDueChange(e.target.value)} aria-label="Filter by due state">
          <option value="">Any due date</option>
          {TASK_DUE_FILTERS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {p.employee && (
          <select
            className={selectClass}
            value={p.employee.value}
            onChange={(e) => p.employee?.onChange(e.target.value)}
            aria-label="Filter by assigned employee"
          >
            <option value="">All employees</option>
            {p.employee.options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2 text-muted-foreground">
          Due from
          <Input type="date" value={p.dateFrom} max={p.dateTo || undefined} onChange={(e) => p.onDateFromChange(e.target.value)} className="w-auto" />
        </label>
        <label className="flex items-center gap-2 text-muted-foreground">
          to
          <Input type="date" value={p.dateTo} min={p.dateFrom || undefined} onChange={(e) => p.onDateToChange(e.target.value)} className="w-auto" />
        </label>
        {p.hasFilters && (
          <Button type="button" variant="ghost" size="sm" onClick={p.onClear}>
            <X aria-hidden /> Clear filters
          </Button>
        )}
      </div>
      {p.rangeError && (
        <p role="alert" className="text-xs text-destructive">
          {p.rangeError}
        </p>
      )}
    </div>
  )
}
