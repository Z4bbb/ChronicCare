import { Search, X } from "lucide-react"
import { ROLES, ROLE_LABELS } from "@/auth/roles"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EMPLOYEE_SORTS, EMPLOYEE_STATUS_FILTERS } from "@/lib/employees"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 sm:w-auto"

interface Props {
  search: string
  onSearchChange: (value: string) => void
  role: string
  onRoleChange: (value: string) => void
  status: string
  onStatusChange: (value: string) => void
  sort: string
  onSortChange: (value: string) => void
  hasFilters: boolean
  onClear: () => void
}

export function EmployeeFilters(p: Props) {
  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <div className="relative w-full sm:max-w-xs sm:flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={p.search}
          onChange={(e) => p.onSearchChange(e.target.value)}
          placeholder="Search by name or email"
          aria-label="Search employees by name or email"
          maxLength={100}
          className="pl-8"
        />
      </div>
      <select className={selectClass} value={p.role} onChange={(e) => p.onRoleChange(e.target.value)} aria-label="Filter by role">
        <option value="">All roles</option>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r]}
          </option>
        ))}
      </select>
      <select className={selectClass} value={p.status} onChange={(e) => p.onStatusChange(e.target.value)} aria-label="Filter by account status">
        <option value="">Any status</option>
        {EMPLOYEE_STATUS_FILTERS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <select className={selectClass} value={p.sort} onChange={(e) => p.onSortChange(e.target.value)} aria-label="Sort employees">
        {EMPLOYEE_SORTS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      {p.hasFilters && (
        <Button type="button" variant="ghost" size="sm" onClick={p.onClear}>
          <X aria-hidden /> Clear filters
        </Button>
      )}
    </div>
  )
}
