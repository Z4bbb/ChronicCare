import { useState } from "react"
import { CircleAlert } from "lucide-react"
import { useAuth } from "@/auth/useAuth"
import { PageHeader } from "@/components/layout/PageHeader"
import { EmployeeDetailSheet } from "@/components/employees/EmployeeDetailSheet"
import { EmployeeFilters } from "@/components/employees/EmployeeFilters"
import { EmployeeList } from "@/components/employees/EmployeeList"
import { PatientPagination } from "@/components/patients/PatientPagination"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { useOpenRecord } from "@/hooks/useOpenRecord"
import { EMPLOYEES_PAGE_SIZE, fetchEmployeeDirectoryPage } from "@/lib/employees"

const SEARCH_DEBOUNCE_MS = 300

/** Visible to owners and managers (route + navigation); only owners get the access controls. */
export default function Employees() {
  const { role, profile } = useAuth()
  const isOwner = role === "owner"

  const [searchInput, setSearchInput] = useState("")
  const [roleFilter, setRoleFilter] = useState("")
  const [status, setStatus] = useState("")
  const [sort, setSort] = useState("name")
  const [attempt, setAttempt] = useState(0)
  const [selectedId, setSelectedId] = useOpenRecord()
  const search = useDebouncedValue(searchInput, SEARCH_DEBOUNCE_MS).trim()

  // The page is stored with the filter set it belongs to, so any filter change returns to page 1
  // without an effect, and a stale response can never be shown for a newer filter set.
  const filterKey = JSON.stringify([search, roleFilter, status, sort])
  const [pageState, setPageState] = useState({ key: filterKey, page: 0 })
  const requestedPage = pageState.key === filterKey ? pageState.page : 0

  const state = useAsyncResult(`${filterKey}:${requestedPage}:${attempt}`, () =>
    fetchEmployeeDirectoryPage({ page: requestedPage, search, role: roleFilter, status, sort })
  )

  const hasFilters = searchInput !== "" || roleFilter !== "" || status !== "" || sort !== "name"
  const filtersApplied = search !== "" || roleFilter !== "" || status !== ""
  const page = state.status === "ready" ? state.data.page : requestedPage

  function clearFilters() {
    setSearchInput("")
    setRoleFilter("")
    setStatus("")
    setSort("name")
  }

  return (
    <>
      <PageHeader
        title="Employees"
        description={
          isOwner
            ? "Browse accounts, review workloads, and manage roles and account status."
            : "Browse accounts and review workloads. Only owners can change roles or account status."
        }
      />

      <EmployeeDetailSheet
        open={selectedId !== null}
        employeeId={selectedId}
        currentUserId={profile?.id ?? null}
        canManageAccess={isOwner}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        onChanged={() => {
          // Filters and page are kept; the directory reloads so the list matches the change.
          setAttempt((n) => n + 1)
        }}
      />

      <EmployeeFilters
        search={searchInput}
        onSearchChange={setSearchInput}
        role={roleFilter}
        onRoleChange={setRoleFilter}
        status={status}
        onStatusChange={setStatus}
        sort={sort}
        onSortChange={setSort}
        hasFilters={hasFilters}
        onClear={clearFilters}
      />

      <Card className="gap-0 py-0">
        {state.status === "loading" && (
          <ul className="divide-y" role="status" aria-label="Loading employees">
            {[0, 1, 2, 3, 4].map((i) => (
              <li key={i} className="flex items-center gap-4 px-4 py-4">
                <div className="h-3 w-1/4 animate-pulse rounded bg-muted" />
                <div className="h-3 w-1/6 animate-pulse rounded bg-muted" />
                <div className="hidden h-3 w-1/5 animate-pulse rounded bg-muted md:block" />
              </li>
            ))}
          </ul>
        )}

        {state.status === "error" && (
          <div role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm text-destructive">
            <span className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>Couldn't load employees. {state.message}</span>
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        )}

        {state.status === "ready" && state.data.rows.length === 0 && (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            {filtersApplied ? "No employees match your search or filters." : "There are no accounts yet."}
          </p>
        )}

        {state.status === "ready" && state.data.rows.length > 0 && (
          <>
            {state.data.workloadsFailed && (
              <p role="status" className="border-b px-4 py-2 text-xs text-muted-foreground">
                Workload summaries couldn't be loaded. The list below is still accurate.
              </p>
            )}
            <EmployeeList
              rows={state.data.rows}
              workloads={state.data.workloads}
              workloadsFailed={state.data.workloadsFailed}
              currentUserId={profile?.id ?? null}
              onSelect={setSelectedId}
            />
          </>
        )}

        {state.status === "ready" && state.data.total > 0 && (
          <PatientPagination
            page={page}
            total={state.data.total}
            pageSize={EMPLOYEES_PAGE_SIZE}
            onPageChange={(next) => setPageState({ key: filterKey, page: next })}
          />
        )}
      </Card>
    </>
  )
}
