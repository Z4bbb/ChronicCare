import { supabase } from "@/lib/supabase"

export const TIME_ZONE = "Asia/Manila"
const LIMIT = 10

export interface ActivityItem {
  id: string
  activityType: string
  description: string | null
  createdAt: string | null
  /** null when no actor, or the profile isn't readable under RLS */
  actorName: string | null
  /** null when no patient, the patient was deleted, or isn't readable under RLS */
  patientName: string | null
}

// PostgREST returns a to-one embed as an object, but normalise defensively.
function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

/**
 * Latest 10 activity logs, newest first. No role or user filter is added:
 * RLS decides what each role sees (owner/manager: all; employee: their own).
 * Embeds use the FK column as the hint, since each FK is the only one to its table.
 */
export async function fetchRecentActivity(): Promise<ActivityItem[]> {
  const { data, error } = await supabase
    .from("activity_logs")
    .select(
      "id, activity_type, description, created_at, actor:profiles!performed_by(full_name), patient:patients!patient_id(first_name, last_name)"
    )
    .order("created_at", { ascending: false, nullsFirst: false })
    .limit(LIMIT)
  if (error) throw new Error(error.message)

  return data.map((row) => {
    const actor = one(row.actor as { full_name: string } | { full_name: string }[] | null)
    const patient = one(
      row.patient as
        | { first_name: string; last_name: string }
        | { first_name: string; last_name: string }[]
        | null
    )
    return {
      id: row.id,
      activityType: row.activity_type,
      description: row.description,
      createdAt: row.created_at,
      actorName: actor?.full_name ?? null,
      patientName: patient ? `${patient.first_name} ${patient.last_name}`.trim() : null,
    }
  })
}

const timeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
})

export function formatActivityTime(iso: string | null): string {
  if (!iso) return ""
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? "" : timeFormatter.format(date)
}
