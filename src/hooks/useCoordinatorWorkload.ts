import { useEffect, useState } from "react"
import { fetchCoordinatorWorkload, type CoordinatorWorkloadRow } from "@/lib/coordinatorWorkload"

export type WorkloadState =
  | { status: "loading" }
  | { status: "ready"; rows: CoordinatorWorkloadRow[] }
  | { status: "error"; message: string }

export function useCoordinatorWorkload(): WorkloadState {
  const [state, setState] = useState<WorkloadState>({ status: "loading" })

  useEffect(() => {
    let cancelled = false
    fetchCoordinatorWorkload()
      .then((rows) => ({ status: "ready", rows }) as const)
      .catch((e: unknown) => ({
        status: "error",
        message: e instanceof Error ? e.message : "Unable to load workload",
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
