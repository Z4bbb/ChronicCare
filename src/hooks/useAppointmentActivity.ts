import { useEffect, useState } from "react"
import { fetchAppointmentActivity, type DayActivity } from "@/lib/appointmentActivity"

export type AppointmentActivityState =
  | { status: "loading" }
  | { status: "ready"; days: DayActivity[] }
  | { status: "error"; message: string }

export function useAppointmentActivity(): AppointmentActivityState {
  const [state, setState] = useState<AppointmentActivityState>({ status: "loading" })

  useEffect(() => {
    let cancelled = false
    fetchAppointmentActivity()
      .then((days) => ({ status: "ready", days }) as const)
      .catch((e: unknown) => ({
        status: "error",
        message: e instanceof Error ? e.message : "Unable to load appointment activity",
      }) as const)
      .then((next) => {
        if (!cancelled) setState(next)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return state
}
