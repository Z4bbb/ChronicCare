import { useState } from "react"
import { useSearchParams } from "react-router-dom"
import { CalendarPlus, CircleAlert, CircleCheck } from "lucide-react"
import { useAuth } from "@/auth/useAuth"
import { MANAGEMENT_ROLES } from "@/auth/roles"
import { AppointmentFilters } from "@/components/appointments/AppointmentFilters"
import { AppointmentDetailSheet } from "@/components/appointments/AppointmentDetailSheet"
import { AppointmentList } from "@/components/appointments/AppointmentList"
import { ScheduleAppointmentSheet } from "@/components/appointments/ScheduleAppointmentSheet"
import { PageHeader } from "@/components/layout/PageHeader"
import { PatientPagination } from "@/components/patients/PatientPagination"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { useOpenRecord } from "@/hooks/useOpenRecord"
import {
  APPOINTMENTS_PAGE_SIZE,
  APPOINTMENT_ATTENTION,
  fetchAppointmentList,
  parseAppointmentAttention,
} from "@/lib/appointments"
import { fetchCoordinatorOptions } from "@/lib/patients"

const SEARCH_DEBOUNCE_MS = 300

export default function Appointments() {
  const { role } = useAuth()
  const isManagement = role !== null && MANAGEMENT_ROLES.includes(role)

  const [searchInput, setSearchInput] = useState("")
  const [typeInput, setTypeInput] = useState("")
  const [status, setStatus] = useState("")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [employeeId, setEmployeeId] = useState("")
  const [attempt, setAttempt] = useState(0)
  // The attention shortcut lives only in the URL (links, refresh and back/forward stay in step).
  // Unsupported values, or ones the role may not use, are ignored.
  const [searchParams, setSearchParams] = useSearchParams()
  const attention = parseAppointmentAttention(searchParams.get("attention"), isManagement)
  function setAttention(value: string) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set("attention", value)
        else next.delete("attention")
        return next
      },
      { replace: true }
    )
  }
  const [scheduling, setScheduling] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  // The open record lives in the URL (?open=<id>); see useOpenRecord for the history behavior.
  const [selectedId, setSelectedId] = useOpenRecord()
  const search = useDebouncedValue(searchInput, SEARCH_DEBOUNCE_MS).trim()
  const type = useDebouncedValue(typeInput, SEARCH_DEBOUNCE_MS).trim()

  // An inverted range is shown as an error and not sent to the server.
  const rangeInvalid = dateFrom !== "" && dateTo !== "" && dateFrom > dateTo
  const queryFrom = rangeInvalid ? "" : dateFrom
  const queryTo = rangeInvalid ? "" : dateTo
  // Only management can pick an employee; employees are scoped by RLS alone.
  const queryEmployee = isManagement ? employeeId : ""

  // The page is stored with the filter set it belongs to, so any filter change falls back
  // to page 1 without an effect.
  const filterKey = JSON.stringify([search, type, status, queryFrom, queryTo, queryEmployee, attention])
  const [pageState, setPageState] = useState({ key: filterKey, page: 0 })
  const requestedPage = pageState.key === filterKey ? pageState.page : 0

  const state = useAsyncResult(`${filterKey}:${requestedPage}:${attempt}`, () =>
    fetchAppointmentList({
      page: requestedPage,
      status,
      dateFrom: queryFrom,
      dateTo: queryTo,
      search,
      type,
      employeeId: queryEmployee,
      attention,
    })
  )

  // Employee filter options. A failed load just leaves the filter empty. Employees never query it.
  const employeeOptions = useAsyncResult(`employees:${isManagement}`, () =>
    isManagement ? fetchCoordinatorOptions() : Promise.resolve([])
  )

  const hasFilters =
    searchInput !== "" ||
    typeInput !== "" ||
    status !== "" ||
    dateFrom !== "" ||
    dateTo !== "" ||
    (isManagement && employeeId !== "") ||
    attention !== ""
  const filtersApplied =
    search !== "" ||
    type !== "" ||
    status !== "" ||
    queryFrom !== "" ||
    queryTo !== "" ||
    queryEmployee !== "" ||
    attention !== ""
  const page = state.status === "ready" ? state.data.page : requestedPage

  function clearFilters() {
    setSearchInput("")
    setTypeInput("")
    setStatus("")
    setDateFrom("")
    setDateTo("")
    setEmployeeId("")
    setAttention("")
  }

  return (
    <>
      <PageHeader
        title="Appointments"
        description={
          isManagement
            ? "Browse and search all patient appointments, newest first."
            : "Browse and search the appointments assigned to you, newest first."
        }
        actions={
          isManagement ? (
            <Button type="button" size="lg" onClick={() => setScheduling(true)}>
              <CalendarPlus aria-hidden /> Schedule appointment
            </Button>
          ) : undefined
        }
      />

      {isManagement && (
        <ScheduleAppointmentSheet
          open={scheduling}
          onOpenChange={setScheduling}
          onScheduled={(message) => {
            setNotice(message)
            setAttempt((n) => n + 1) // reload the list; the new appointment is on the page that fits the sort
          }}
        />
      )}

      <AppointmentDetailSheet
        open={selectedId !== null}
        appointmentId={selectedId}
        isManagement={isManagement}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null)
        }}
        onUpdated={(message) => {
          setNotice(message)
          setAttempt((n) => n + 1) // reload the list with the saved values
        }}
      />

      {notice && (
        <p role="status" className="mb-4 flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span>{notice}</span>
        </p>
      )}

      <AppointmentFilters
        search={searchInput}
        onSearchChange={setSearchInput}
        type={typeInput}
        onTypeChange={setTypeInput}
        status={status}
        onStatusChange={setStatus}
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
        attention={{
          value: attention,
          onChange: setAttention,
          options: APPOINTMENT_ATTENTION.filter((o) => isManagement || !o.management).map((o) => ({ value: o.value, label: o.label })),
        }}
        rangeError={rangeInvalid ? "The start date must be on or before the end date." : undefined}
        hasFilters={hasFilters}
        onClear={clearFilters}
      />

      <Card className="gap-0 py-0">
        {state.status === "loading" && (
          <ul className="divide-y" role="status" aria-label="Loading appointments">
            {[0, 1, 2, 3, 4].map((i) => (
              <li key={i} className="flex items-center gap-4 px-4 py-4">
                <div className="h-3 w-1/5 animate-pulse rounded bg-muted" />
                <div className="h-3 w-1/4 animate-pulse rounded bg-muted" />
                <div className="hidden h-3 w-1/6 animate-pulse rounded bg-muted md:block" />
              </li>
            ))}
          </ul>
        )}

        {state.status === "error" && (
          <div role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm text-destructive">
            <span className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>Couldn't load appointments. {state.message}</span>
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        )}

        {state.status === "ready" && state.data.rows.length === 0 && (
          <p className="px-4 py-12 text-center text-sm text-muted-foreground">
            {filtersApplied
              ? "No appointments match your search or filters."
              : isManagement
                ? "No appointments have been scheduled yet."
                : "No appointments are assigned to you yet."}
          </p>
        )}

        {state.status === "ready" && state.data.rows.length > 0 && <AppointmentList rows={state.data.rows} onSelect={setSelectedId} />}

        {state.status === "ready" && state.data.total > 0 && (
          <PatientPagination
            page={page}
            total={state.data.total}
            pageSize={APPOINTMENTS_PAGE_SIZE}
            onPageChange={(next) => setPageState({ key: filterKey, page: next })}
          />
        )}
      </Card>
    </>
  )
}
