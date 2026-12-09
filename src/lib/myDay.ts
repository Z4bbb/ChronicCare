import { manilaDayStart } from "@/lib/appointments"
import { todayDateKey } from "@/lib/datetime"
import { one } from "@/lib/patients"
import { supabase } from "@/lib/supabase"

/** Rows shown per list on the dashboard; the total is still reported. */
export const MY_DAY_LIMIT = 5

export interface MyDayPatient {
  id: string
  code: string
  name: string
}

export interface MyDayTask {
  id: string
  title: string
  priority: string
  /** timestamptz ISO string */
  dueDate: string | null
  /** null when the task has no patient or the record isn't readable under RLS. */
  patient: MyDayPatient | null
}

export interface MyDayAppointment {
  id: string
  type: string | null
  date: string | null
  patient: MyDayPatient | null
}

export interface MyDayList<T> {
  rows: T[]
  /** Total matching rows, which can exceed rows.length. */
  total: number
}

interface RawPatient {
  id: string
  patient_code: string
  first_name: string
  last_name: string
}

const patientOf = (raw: RawPatient | RawPatient[] | null): MyDayPatient | null => {
  const p = one(raw)
  return p ? { id: p.id, code: p.patient_code, name: `${p.first_name} ${p.last_name}`.trim() } : null
}

const PATIENT_EMBED = "patient:patients(id, patient_code, first_name, last_name)"
const OPEN = ["pending", "in_progress"]

interface RawTask {
  id: string
  title: string
  priority: string
  due_date: string | null
  patient: RawPatient | RawPatient[] | null
}

/**
 * The employee's own open tasks that are overdue (due before now) or due today (the Manila
 * calendar day). Filtered by the signed-in user's id as well as RLS. Earliest due first.
 */
async function fetchMyTasks(userId: string, kind: "overdue" | "today"): Promise<MyDayList<MyDayTask>> {
  let query = supabase
    .from("tasks")
    .select(`id, title, priority, due_date, ${PATIENT_EMBED}`, { count: "exact" })
    .eq("assigned_to", userId)
    .in("status", OPEN)

  if (kind === "overdue") {
    query = query.lt("due_date", new Date().toISOString())
  } else {
    const today = todayDateKey()
    query = query.gte("due_date", manilaDayStart(today)).lt("due_date", manilaDayStart(today, 1))
  }

  const { data, error, count } = await query
    .order("due_date", { ascending: true })
    .order("id") // tie-breaker
    .limit(MY_DAY_LIMIT)
  if (error) throw new Error(error.message)
  if (count === null) throw new Error("Task count unavailable")

  const rows = ((data ?? []) as unknown as RawTask[]).map((t) => ({
    id: t.id,
    title: t.title,
    priority: t.priority,
    dueDate: t.due_date,
    patient: patientOf(t.patient),
  }))
  return { rows, total: count }
}

export const fetchMyOverdueTasks = (userId: string) => fetchMyTasks(userId, "overdue")
export const fetchMyTasksDueToday = (userId: string) => fetchMyTasks(userId, "today")

interface RawAppointment {
  id: string
  appointment_type: string | null
  appointment_date: string | null
  patient: RawPatient | RawPatient[] | null
}

/** The employee's own scheduled appointments in the future, nearest first. */
export async function fetchMyNextAppointments(userId: string): Promise<MyDayList<MyDayAppointment>> {
  const { data, error, count } = await supabase
    .from("appointments")
    .select(`id, appointment_type, appointment_date, ${PATIENT_EMBED}`, { count: "exact" })
    .eq("assigned_employee_id", userId)
    .eq("status", "scheduled")
    .gt("appointment_date", new Date().toISOString())
    .order("appointment_date", { ascending: true })
    .order("id") // tie-breaker
    .limit(MY_DAY_LIMIT)
  if (error) throw new Error(error.message)
  if (count === null) throw new Error("Appointment count unavailable")

  const rows = ((data ?? []) as unknown as RawAppointment[]).map((a) => ({
    id: a.id,
    type: a.appointment_type,
    date: a.appointment_date,
    patient: patientOf(a.patient),
  }))
  return { rows, total: count }
}
