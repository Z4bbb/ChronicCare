import { useEffect, useState } from "react"
import {
  fetchPatientDirectory,
  type PatientDirectoryParams,
  type PatientDirectoryResult,
} from "@/lib/patients"

export type PatientDirectoryState =
  | { status: "loading" }
  | ({ status: "ready" } & PatientDirectoryResult)
  | { status: "error"; message: string }

type Settled = { key: string } & (
  | { ok: true; result: PatientDirectoryResult }
  | { ok: false; message: string }
)

/**
 * Fetches one page whenever the params change. The latest settled result is stored
 * with the request key it answers, so "loading" is derived (no setState in the
 * effect body) and a stale response can never be shown for newer params.
 */
export function usePatientDirectory(params: PatientDirectoryParams): PatientDirectoryState {
  const { page, search, status, conditionId, coordinatorId } = params
  const key = JSON.stringify([page, search, status, conditionId, coordinatorId])
  const [settled, setSettled] = useState<Settled | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchPatientDirectory({ page, search, status, conditionId, coordinatorId })
      .then((result): Settled => ({ key, ok: true, result }))
      .catch(
        (e: unknown): Settled => ({
          key,
          ok: false,
          message: e instanceof Error ? e.message : "Unable to load patients",
        })
      )
      .then((next) => {
        if (!cancelled) setSettled(next)
      })
    return () => {
      cancelled = true
    }
  }, [key, page, search, status, conditionId, coordinatorId])

  if (!settled || settled.key !== key) return { status: "loading" }
  return settled.ok ? { status: "ready", ...settled.result } : { status: "error", message: settled.message }
}
