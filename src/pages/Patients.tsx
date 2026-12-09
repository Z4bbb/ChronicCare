import { useState } from "react"
import { CircleAlert, UserPlus } from "lucide-react"
import { Link, useSearchParams } from "react-router-dom"
import { useAuth } from "@/auth/useAuth"
import { MANAGEMENT_ROLES } from "@/auth/roles"
import { PageHeader } from "@/components/layout/PageHeader"
import { PatientFilters } from "@/components/patients/PatientFilters"
import { PatientList } from "@/components/patients/PatientList"
import { PatientPagination } from "@/components/patients/PatientPagination"
import { buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { usePatientDirectory } from "@/hooks/usePatientDirectory"
import { usePatientFilterOptions } from "@/hooks/usePatientFilterOptions"
import { parseCoordinatorParam } from "@/lib/patients"

const SEARCH_DEBOUNCE_MS = 300

export default function Patients() {
  const { role } = useAuth()
  const isManagement = role !== null && MANAGEMENT_ROLES.includes(role)

  const [searchInput, setSearchInput] = useState("")
  const [status, setStatus] = useState("")
  const [conditionId, setConditionId] = useState("")
  // The coordinator filter lives only in the URL, so the dashboard link (?coordinator=none), refresh
  // and back/forward agree with what is shown. Unsupported values are ignored.
  const [searchParams, setSearchParams] = useSearchParams()
  const coordinatorId = parseCoordinatorParam(searchParams.get("coordinator"))
  function setCoordinatorId(value: string) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set("coordinator", value)
        else next.delete("coordinator")
        return next
      },
      { replace: true }
    )
  }
  const search = useDebouncedValue(searchInput, SEARCH_DEBOUNCE_MS).trim()

  // The page is stored with the filter set it belongs to; any filter change
  // (including the debounced search) therefore falls back to page 1 without an effect.
  const filterKey = JSON.stringify([search, status, conditionId, coordinatorId])
  const [pageState, setPageState] = useState({ key: filterKey, page: 0 })
  const requestedPage = pageState.key === filterKey ? pageState.page : 0

  const state = usePatientDirectory({
    page: requestedPage,
    search,
    status,
    conditionId,
    // Only management can pick a coordinator; employees are scoped by RLS alone.
    coordinatorId: isManagement ? coordinatorId : "",
  })
  const options = usePatientFilterOptions(isManagement)

  const hasFilters = search !== "" || status !== "" || conditionId !== "" || (isManagement && coordinatorId !== "")
  const page = state.status === "ready" ? state.page : requestedPage

  return (
    <>
      <PageHeader
        title="Patients"
        description={
          isManagement
            ? "Browse and search all enrolled patients, their conditions and care coordinators."
            : "Browse and search the patients assigned to you."
        }
        actions={
          isManagement ? (
            <Link to="/patients/new" className={buttonVariants({ size: "lg" })}>
              <UserPlus aria-hidden /> Register patient
            </Link>
          ) : undefined
        }
      />

      <PatientFilters
        search={searchInput}
        onSearchChange={setSearchInput}
        status={status}
        onStatusChange={setStatus}
        conditionId={conditionId}
        onConditionChange={setConditionId}
        conditions={options.conditions}
        coordinator={
          isManagement
            ? { value: coordinatorId, onChange: setCoordinatorId, options: options.coordinators }
            : undefined
        }
      />

      <Card className="gap-0 py-0">
        {state.status === "loading" && (
          <ul className="divide-y" role="status" aria-label="Loading patients">
            {[0, 1, 2, 3, 4].map((i) => (
              <li key={i} className="flex items-center gap-4 px-4 py-4">
                <div className="h-3 w-1/4 animate-pulse rounded bg-muted" />
                <div className="h-3 w-1/6 animate-pulse rounded bg-muted" />
                <div className="hidden h-3 w-1/4 animate-pulse rounded bg-muted md:block" />
              </li>
            ))}
          </ul>
        )}

        {state.status === "error" && (
          <p role="alert" className="flex items-start gap-2 p-4 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Couldn't load patients. {state.message}</span>
          </p>
        )}

        {state.status === "ready" && state.rows.length === 0 && (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            {hasFilters
              ? "No patients match your search or filters."
              : isManagement
                ? "No patients have been registered yet."
                : "No patients are assigned to you yet."}
          </p>
        )}

        {state.status === "ready" && state.rows.length > 0 && <PatientList rows={state.rows} />}

        {state.status === "ready" && state.total > 0 && (
          <PatientPagination
            page={page}
            total={state.total}
            onPageChange={(next) => setPageState({ key: filterKey, page: next })}
          />
        )}
      </Card>
    </>
  )
}
