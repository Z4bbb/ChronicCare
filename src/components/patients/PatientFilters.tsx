import { Search } from "lucide-react"
import { Input } from "@/components/ui/input"
import { NO_COORDINATOR, PATIENT_STATUSES, type Option } from "@/lib/patients"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 sm:w-auto"

interface Props {
  search: string
  onSearchChange: (value: string) => void
  status: string
  onStatusChange: (value: string) => void
  conditionId: string
  onConditionChange: (value: string) => void
  conditions: Option[]
  /** Omit for roles that must not see the coordinator filter. */
  coordinator?: { value: string; onChange: (value: string) => void; options: Option[] }
}

export function PatientFilters(p: Props) {
  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <div className="relative w-full sm:max-w-xs sm:flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={p.search}
          onChange={(e) => p.onSearchChange(e.target.value)}
          placeholder="Search name or patient code"
          aria-label="Search patients by name or patient code"
          maxLength={100}
          className="pl-8"
        />
      </div>
      <select className={selectClass} value={p.status} onChange={(e) => p.onStatusChange(e.target.value)} aria-label="Filter by status">
        <option value="">All statuses</option>
        {PATIENT_STATUSES.map((s) => (
          <option key={s} value={s}>
            {s.charAt(0).toUpperCase() + s.slice(1)}
          </option>
        ))}
      </select>
      <select className={selectClass} value={p.conditionId} onChange={(e) => p.onConditionChange(e.target.value)} aria-label="Filter by condition">
        <option value="">All conditions</option>
        {p.conditions.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
      {p.coordinator && (
        <select
          className={selectClass}
          value={p.coordinator.value}
          onChange={(e) => p.coordinator?.onChange(e.target.value)}
          aria-label="Filter by care coordinator"
        >
          <option value="">All coordinators</option>
          <option value={NO_COORDINATOR}>No coordinator</option>
          {p.coordinator.options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}
