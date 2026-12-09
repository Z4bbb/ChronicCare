import { Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { APPOINTMENT_STATUSES } from "@/lib/appointments"
import { humanize } from "@/lib/datetime"
import type { Option } from "@/lib/patients"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 sm:w-auto"

interface Props {
  search: string
  onSearchChange: (value: string) => void
  type: string
  onTypeChange: (value: string) => void
  status: string
  onStatusChange: (value: string) => void
  dateFrom: string
  onDateFromChange: (value: string) => void
  dateTo: string
  onDateToChange: (value: string) => void
  /** Omit for roles that must not see the employee filter. */
  employee?: { value: string; onChange: (value: string) => void; options: Option[] }
  /** Dashboard shortcuts (kept in the URL by the page). */
  attention: { value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }
  rangeError?: string
  hasFilters: boolean
  onClear: () => void
}

export function AppointmentFilters(p: Props) {
  return (
    <div className="mb-4 flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative w-full sm:max-w-xs sm:flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={p.search}
            onChange={(e) => p.onSearchChange(e.target.value)}
            placeholder="Search patient name or code"
            aria-label="Search appointments by patient name or code"
            maxLength={100}
            className="pl-8"
          />
        </div>
        <Input
          type="search"
          value={p.type}
          onChange={(e) => p.onTypeChange(e.target.value)}
          placeholder="Appointment type"
          aria-label="Filter by appointment type"
          maxLength={100}
          className="sm:w-44"
        />
        <select className={selectClass} value={p.status} onChange={(e) => p.onStatusChange(e.target.value)} aria-label="Filter by status">
          <option value="">All statuses</option>
          {APPOINTMENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </select>
        <select
          className={selectClass}
          value={p.attention.value}
          onChange={(e) => p.attention.onChange(e.target.value)}
          aria-label="Filter by attention"
        >
          <option value="">No attention filter</option>
          {p.attention.options.map((o) => (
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
          From
          <Input type="date" value={p.dateFrom} max={p.dateTo || undefined} onChange={(e) => p.onDateFromChange(e.target.value)} className="w-auto" />
        </label>
        <label className="flex items-center gap-2 text-muted-foreground">
          To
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
