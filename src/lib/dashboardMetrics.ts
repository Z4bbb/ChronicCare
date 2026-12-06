import { supabase } from "@/lib/supabase"

/**
 * Head-only exact counts: no rows are transferred, and RLS applies using the
 * signed-in user's session. A null count is treated as a failure, never as 0.
 */
async function count(
  query: PromiseLike<{ count: number | null; error: { message: string } | null }>
): Promise<number> {
  const { count, error } = await query
  if (error) throw new Error(error.message)
  if (count === null) throw new Error("Count unavailable")
  return count
}

const head = { count: "exact", head: true } as const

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
