import { supabase } from "@/lib/supabase"

/**
 * Head-only exact counts: no rows are transferred, and RLS applies using the
 * signed-in user's session. A null count is treated as a failure, never as 0.
 */
export async function count(
  query: PromiseLike<{ count: number | null; error: { message: string } | null }>
): Promise<number> {
  const { count, error } = await query
  if (error) throw new Error(error.message)
  if (count === null) throw new Error("Count unavailable")
  return count
}

export const head = { count: "exact", head: true } as const

export const dashboardQueries = {
  /** All patients visible under RLS (employees: assigned patients only). */
  patients: () => count(supabase.from("patients").select("id", head)),

  /** Scheduled appointments strictly in the future. */
  upcomingAppointments: () =>
    count(
      supabase
        .from("appointments")
        .select("id", head)
        .eq("status", "scheduled")
        .gt("appointment_date", new Date().toISOString())
    ),

  /** Tasks still open: pending or in progress. */
  pendingTasks: () =>
    count(supabase.from("tasks").select("id", head).in("status", ["pending", "in_progress"])),

  /** Active employee accounts. Only meaningful for owner/manager (profiles RLS). */
  activeEmployees: () =>
    count(supabase.from("profiles").select("id", head).eq("role", "employee").eq("is_active", true)),
}

/**
 * "Needs attention" counts for owners and managers. Same predicates as the list pages the cards
 * link to (?due=overdue, ?attention=past-due, ?attention=unassigned, ?coordinator=none), so a
 * card and its list agree. Head-only counts; RLS applies.
 */
export const attentionQueries = {
  /** Open tasks past their due date. Tasks without a due date never match. */
  overdueTasks: () =>
    count(
      supabase
        .from("tasks")
        .select("id", head)
        .in("status", ["pending", "in_progress"])
        .lt("due_date", new Date().toISOString())
    ),

  /** Still scheduled although the appointment time has passed. Nothing is changed automatically. */
  pastDueAppointments: () =>
    count(
      supabase
        .from("appointments")
        .select("id", head)
        .eq("status", "scheduled")
        .lt("appointment_date", new Date().toISOString())
    ),

  /** Future scheduled appointments with no assigned employee. */
  unassignedUpcomingAppointments: () =>
    count(
      supabase
        .from("appointments")
        .select("id", head)
        .eq("status", "scheduled")
        .gt("appointment_date", new Date().toISOString())
        .is("assigned_employee_id", null)
    ),

  /** Active patients with no active assignment (status active and not ended). */
  patientsWithoutCoordinator: () =>
    count(
      supabase
        .from("patients")
        .select("id, no_coordinator:patient_assignments!left(id)", head)
        .eq("status", "active")
        .eq("no_coordinator.status", "active")
        .is("no_coordinator.ended_at", null)
        .is("no_coordinator", null)
    ),
}
