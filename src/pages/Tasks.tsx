import { useState } from "react"
import { useSearchParams } from "react-router-dom"
import { CircleAlert, CircleCheck, Plus } from "lucide-react"
import { useAuth } from "@/auth/useAuth"
import { MANAGEMENT_ROLES } from "@/auth/roles"
import { PageHeader } from "@/components/layout/PageHeader"
import { PatientPagination } from "@/components/patients/PatientPagination"
import { CreateTaskSheet } from "@/components/tasks/CreateTaskSheet"
import { TaskDetailSheet } from "@/components/tasks/TaskDetailSheet"
import { TaskFilters } from "@/components/tasks/TaskFilters"
import { TaskList } from "@/components/tasks/TaskList"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { useOpenRecord } from "@/hooks/useOpenRecord"
import { fetchCoordinatorOptions } from "@/lib/patients"
import { TASKS_PAGE_SIZE, fetchTaskList, parseTaskDue } from "@/lib/tasks"

const SEARCH_DEBOUNCE_MS = 300

export default function Tasks() {
  const { role } = useAuth()
  const isManagement = role !== null && MANAGEMENT_ROLES.includes(role)

  const [searchInput, setSearchInput] = useState("")
  const [patientInput, setPatientInput] = useState("")
  const [status, setStatus] = useState("")
  const [priority, setPriority] = useState("")
  // The due filter (including the dashboard shortcuts) lives only in the URL, so links, refresh and
  // back/forward always agree with what is shown. Unsupported values are ignored.
  const [searchParams, setSearchParams] = useSearchParams()
  const due = parseTaskDue(searchParams.get("due"))
  function setDue(value: string) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set("due", value)
        else next.delete("due")
        return next
      },
      { replace: true }
    )
  }
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [employeeId, setEmployeeId] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  // The open record lives in the URL (?open=<id>); see useOpenRecord for the history behavior.
  const [selectedId, setSelectedId] = useOpenRecord()
  const search = useDebouncedValue(searchInput, SEARCH_DEBOUNCE_MS).trim()
  const patient = useDebouncedValue(patientInput, SEARCH_DEBOUNCE_MS).trim()

  // An inverted range is shown as an error and not sent to the server.
  const rangeInvalid = dateFrom !== "" && dateTo !== "" && dateFrom > dateTo
  const queryFrom = rangeInvalid ? "" : dateFrom
  const queryTo = rangeInvalid ? "" : dateTo
  // Only management can pick an employee; employees are scoped by RLS alone.
  const queryEmployee = isManagement ? employeeId : ""

  // The page is stored with the filter set it belongs to, so any filter change falls back
  // to page 1 without an effect.
  const filterKey = JSON.stringify([search, patient, status, priority, due, queryFrom, queryTo, queryEmployee])
  const [pageState, setPageState] = useState({ key: filterKey, page: 0 })
  const requestedPage = pageState.key === filterKey ? pageState.page : 0

  const state = useAsyncResult(`${filterKey}:${requestedPage}:${attempt}`, () =>
    fetchTaskList({
      page: requestedPage,
      status,
      priority,
      due,
      dateFrom: queryFrom,
      dateTo: queryTo,
      search,
      patient,
      employeeId: queryEmployee,
    })
  )

  // Employee filter options. A failed load just leaves the filter empty. Employees never query it.
  const employeeOptions = useAsyncResult(`employees:${isManagement}`, () =>
    isManagement ? fetchCoordinatorOptions() : Promise.resolve([])
  )

  const hasFilters =
    searchInput !== "" ||
    patientInput !== "" ||
    status !== "" ||
    priority !== "" ||
    due !== "" ||
    dateFrom !== "" ||
    dateTo !== "" ||
    (isManagement && employeeId !== "")
  const filtersApplied =
    search !== "" ||
    patient !== "" ||
    status !== "" ||
    priority !== "" ||
    due !== "" ||
    queryFrom !== "" ||
    queryTo !== "" ||
    queryEmployee !== ""
  const page = state.status === "ready" ? state.data.page : requestedPage

  function clearFilters() {
    setSearchInput("")
    setPatientInput("")
    setStatus("")
    setPriority("")
    setDue("")
    setDateFrom("")
    setDateTo("")
    setEmployeeId("")
  }

  return (
    <>
      <PageHeader
        title="Tasks"
        description={
          isManagement
            ? "Browse and search all tasks, earliest due date first."
            : "Browse and search the tasks assigned to you, earliest due date first."
        }
        actions={
          isManagement ? (
            <Button type="button" size="lg" onClick={() => setCreating(true)}>
              <Plus aria-hidden /> Create task
            </Button>
          ) : undefined
        }
      />

      {isManagement && (
        <CreateTaskSheet
          open={creating}
          onOpenChange={setCreating}
          onCreated={(message) => {
            // Filters and page are kept; the new task may sit outside the current view.
            setNotice(filtersApplied ? `${message} It may not appear while filters are applied.` : message)
            setAttempt((n) => n + 1)
          }}
        />
      )}

      <TaskDetailSheet
        open={selectedId !== null}
        taskId={selectedId}
        isManagement={isManagement}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        onUpdated={(message) => {
          // Filters and page are kept; the list reloads with the saved values.
          setNotice(message)
          setAttempt((n) => n + 1)
        }}
      />

      {notice && (
        <p role="status" className="mb-4 flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span>{notice}</span>
        </p>
      )}

      <TaskFilters
        search={searchInput}
        onSearchChange={setSearchInput}
        patient={patientInput}
        onPatientChange={setPatientInput}
        status={status}
        onStatusChange={setStatus}
        priority={priority}
        onPriorityChange={setPriority}
        due={due}
        onDueChange={setDue}
        dateFrom={dateFrom}
        onDateFromChange={setDateFrom}
        dateTo={dateTo}
        onDateToChange={setDateTo}
        employee={
          isManagement
            ? {
                value: employeeId,
                onChange: setEmployeeId,
                options: employeeOptions.status === "ready" ? employeeOptions.data : [],
              }
            : undefined
        }
        rangeError={rangeInvalid ? "The start date must be on or before the end date." : undefined}
        hasFilters={hasFilters}
        onClear={clearFilters}
      />

      <Card className="gap-0 py-0">
        {state.status === "loading" && (
          <ul className="divide-y" role="status" aria-label="Loading tasks">
            {[0, 1, 2, 3, 4].map((i) => (
              <li key={i} className="flex items-center gap-4 px-4 py-4">
                <div className="h-3 w-1/4 animate-pulse rounded bg-muted" />
                <div className="h-3 w-1/5 animate-pulse rounded bg-muted" />
                <div className="hidden h-3 w-1/6 animate-pulse rounded bg-muted md:block" />
              </li>
            ))}
          </ul>
        )}

        {state.status === "error" && (
          <div role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm text-destructive">
            <span className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>Couldn't load tasks. {state.message}</span>
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        )}

        {state.status === "ready" && state.data.rows.length === 0 && (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            {filtersApplied
              ? "No tasks match your search or filters."
              : isManagement
                ? "There are no tasks yet."
                : "No tasks are assigned to you yet."}
          </p>
        )}

        {state.status === "ready" && state.data.rows.length > 0 && <TaskList rows={state.data.rows} onSelect={setSelectedId} />}

        {state.status === "ready" && state.data.total > 0 && (
          <PatientPagination
            page={page}
            total={state.data.total}
            pageSize={TASKS_PAGE_SIZE}
            onPageChange={(next) => setPageState({ key: filterKey, page: next })}
          />
        )}
      </Card>
    </>
  )
}
