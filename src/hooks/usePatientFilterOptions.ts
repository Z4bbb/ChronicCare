import { useEffect, useState } from "react"
import { fetchConditionOptions, fetchCoordinatorOptions, type Option } from "@/lib/patients"

/**
 * Options for the condition filter and (owner/manager only) the coordinator filter.
 * A failed load just leaves that filter empty; the directory itself still works.
 */
export function usePatientFilterOptions(includeCoordinators: boolean) {
  const [conditions, setConditions] = useState<Option[]>([])
  const [coordinators, setCoordinators] = useState<Option[]>([])

  useEffect(() => {
    let cancelled = false
    fetchConditionOptions()
      .then((o) => !cancelled && setConditions(o))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!includeCoordinators) return
    let cancelled = false
    fetchCoordinatorOptions()
      .then((o) => !cancelled && setCoordinators(o))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [includeCoordinators])

  return { conditions, coordinators: includeCoordinators ? coordinators : [] }
}
