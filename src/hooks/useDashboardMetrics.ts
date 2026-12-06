import { useEffect, useMemo, useState } from "react"
import { Calendar, CheckSquare, UserCog, Users, type LucideIcon } from "lucide-react"
import { MANAGEMENT_ROLES, canAccess, type Role } from "@/auth/roles"
import { dashboardQueries } from "@/lib/dashboardMetrics"

export type MetricId = "patients" | "appointments" | "tasks" | "employees"

export type MetricResult = { status: "loading" } | { status: "ready"; value: number } | { status: "error"; message: string }

export interface DashboardMetric {
  id: MetricId
  label: string
  caption: string
  icon: LucideIcon
  result: MetricResult
}

interface MetricDefinition {
  id: MetricId
  label: (role: Role) => string
  caption: (role: Role) => string
  icon: LucideIcon
  roles?: readonly Role[]
  fetch: () => Promise<number>
}

const definitions: MetricDefinition[] = [
  {
    id: "patients",
    label: (role) => (role === "employee" ? "My Patients" : "Total Patients"),
    caption: (role) => (role === "employee" ? "Assigned to you" : "All enrolled patients"),
    icon: Users,
    fetch: dashboardQueries.patients,
  },
  {
    id: "appointments",
    label: (role) => (role === "employee" ? "My Upcoming Appointments" : "Upcoming Appointments"),
    caption: () => "Scheduled from now on",
    icon: Calendar,
    fetch: dashboardQueries.upcomingAppointments,
  },
  {
    id: "tasks",
    label: (role) => (role === "employee" ? "My Pending Tasks" : "Pending Tasks"),
    caption: () => "Pending or in progress",
    icon: CheckSquare,
    fetch: dashboardQueries.pendingTasks,
  },
  {
    id: "employees",
    label: () => "Active Employees",
    caption: () => "Active employee accounts",
    icon: UserCog,
    roles: MANAGEMENT_ROLES,
    fetch: dashboardQueries.activeEmployees,
  },
]

/** Loads each visible metric independently so one failure doesn't hide the rest. */
export function useDashboardMetrics(role: Role | null): DashboardMetric[] {
  const [results, setResults] = useState<Partial<Record<MetricId, MetricResult>>>({})

  const visible = useMemo(
    () => (role ? definitions.filter((d) => canAccess(role, d.roles)) : []),
    [role]
  )

  useEffect(() => {
    let cancelled = false
    for (const def of visible) {
      def
        .fetch()
        .then((value) => ({ status: "ready", value }) as const)
        .catch((e: unknown) => ({
          status: "error",
          message: e instanceof Error ? e.message : "Unable to load",
        }) as const)
        .then((result) => {
          if (!cancelled) setResults((prev) => ({ ...prev, [def.id]: result }))
        })
    }
    return () => {
      cancelled = true
    }
  }, [visible])

  return role
    ? visible.map((d) => ({
        id: d.id,
        label: d.label(role),
        caption: d.caption(role),
        icon: d.icon,
        result: results[d.id] ?? { status: "loading" },
      }))
    : []
}
