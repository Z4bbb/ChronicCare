import { useEffect, useState } from "react"
import { fetchRecentActivity, type ActivityItem } from "@/lib/recentActivity"

export type RecentActivityState =
  | { status: "loading" }
  | { status: "ready"; items: ActivityItem[] }
  | { status: "error"; message: string }

export function useRecentActivity(): RecentActivityState {
  const [state, setState] = useState<RecentActivityState>({ status: "loading" })

  useEffect(() => {
    let cancelled = false
    fetchRecentActivity()
      .then((items) => ({ status: "ready", items }) as const)
      .catch((e: unknown) => ({
        status: "error",
        message: e instanceof Error ? e.message : "Unable to load recent activity",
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
