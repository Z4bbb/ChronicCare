import { supabase } from "@/lib/supabase"

export const TIME_ZONE = "Asia/Manila"
const DAYS = 7
const PAGE_SIZE = 1000 // PostgREST default max rows per request

export interface DayActivity {
  /** Manila calendar date, YYYY-MM-DD */
  date: string
  /** Short axis label, e.g. "Mon 8" */
  day: string
  /** Tooltip label, e.g. "Monday, December 8" */
  fullLabel: string
  scheduled: number
  completed: number
  missed: number
}

type ChartStatus = "scheduled" | "completed" | "missed"
const CHART_STATUSES: ChartStatus[] = ["scheduled", "completed", "missed"] // cancelled excluded

// en-CA formats as YYYY-MM-DD.
const dateKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

/** Manila calendar date (YYYY-MM-DD) of an instant. */
export function manilaDateKey(instant: Date): string {
  return dateKeyFormatter.format(instant)
}

function shiftDateKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function labelsFor(key: string) {
  const [y, m, d] = key.split("-").map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  const opts = { timeZone: "UTC" } as const
  return {
    day: `${utc.toLocaleDateString("en-US", { ...opts, weekday: "short" })} ${d}`,
    fullLabel: utc.toLocaleDateString("en-US", { ...opts, weekday: "long", month: "long", day: "numeric" }),
  }
}

/**
 * Appointments (scheduled/completed/missed) per Manila calendar day for the last
 * 7 days including today, under the signed-in user's RLS. Days with no
 * appointments are included with zero counts.
 */
export async function fetchAppointmentActivity(now: Date = new Date()): Promise<DayActivity[]> {
  const todayKey = manilaDateKey(now)
  const keys = Array.from({ length: DAYS }, (_, i) => shiftDateKey(todayKey, i - (DAYS - 1)))

  // Manila is UTC+8 with no DST, so local midnight is a fixed offset. Window is
  // [midnight of first day, midnight after today) in Manila time.
  const start = new Date(`${keys[0]}T00:00:00+08:00`).toISOString()
  const end = new Date(`${shiftDateKey(todayKey, 1)}T00:00:00+08:00`).toISOString()

  const days = new Map<string, DayActivity>(
    keys.map((date) => [date, { date, ...labelsFor(date), scheduled: 0, completed: 0, missed: 0 }])
  )

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("appointments")
      .select("id, appointment_date, status")
      .gte("appointment_date", start)
      .lt("appointment_date", end)
      .in("status", CHART_STATUSES)
      .order("id")
      .range(from, from + PAGE_SIZE - 1)
    if (error) throw new Error(error.message)

    for (const row of data) {
      // Group by the Manila calendar day, not the UTC day.
      const bucket = days.get(manilaDateKey(new Date(row.appointment_date)))
      if (bucket) bucket[row.status as ChartStatus] += 1
    }
    if (data.length < PAGE_SIZE) break
  }

  return keys.map((k) => days.get(k)!)
}
