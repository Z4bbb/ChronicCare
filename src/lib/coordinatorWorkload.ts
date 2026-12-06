import { supabase } from "@/lib/supabase"

export interface CoordinatorWorkloadRow {
  employeeId: string
  fullName: string
  activePatients: number
}

const PAGE_SIZE = 1000 // PostgREST default max rows per request
const PROFILE_CHUNK = 100

/**
 * Active patients per employee, under the signed-in user's RLS:
 * owner/manager see every assignment; an employee sees only their own.
 */
export async function fetchCoordinatorWorkload(): Promise<CoordinatorWorkloadRow[]> {
  // 1. Active assignments whose patient is also active. patient_assignments has a
  //    single FK to patients, so `patients!inner` is unambiguous. Paged so large
  //    datasets aren't silently truncated at the server's row limit.
  const counts = new Map<string, number>()
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("patient_assignments")
      .select("id, employee_id, patients!inner(status)")
      .eq("status", "active")
      .eq("patients.status", "active")
      .order("id")
      .range(from, from + PAGE_SIZE - 1)
    if (error) throw new Error(error.message)
    for (const row of data) {
      counts.set(row.employee_id, (counts.get(row.employee_id) ?? 0) + 1)
    }
    if (data.length < PAGE_SIZE) break
  }
  if (counts.size === 0) return []

  // 2. Names. profiles is queried separately: patient_assignments has two FKs to
  //    profiles (employee_id, assigned_by), so an embed would be ambiguous.
  const ids = [...counts.keys()]
  const rows: CoordinatorWorkloadRow[] = []
  for (let i = 0; i < ids.length; i += PROFILE_CHUNK) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", ids.slice(i, i + PROFILE_CHUNK))
      .eq("role", "employee")
      .eq("is_active", true)
    if (error) throw new Error(error.message)
    for (const p of data) {
      rows.push({ employeeId: p.id, fullName: p.full_name, activePatients: counts.get(p.id) ?? 0 })
    }
  }

  return rows.sort((a, b) => b.activePatients - a.activePatients || a.fullName.localeCompare(b.fullName))
}
