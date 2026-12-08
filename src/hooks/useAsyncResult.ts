import { useEffect, useRef, useState } from "react"

export type AsyncState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; message: string }

type Settled<T> = { key: string } & ({ ok: true; data: T } | { ok: false; message: string })

/**
 * Runs `load` whenever `key` changes. The settled result is stored with the key it
 * answers, so "loading" is derived and a stale response is never shown for a newer key.
 */
export function useAsyncResult<T>(key: string, load: () => Promise<T>): AsyncState<T> {
  const [settled, setSettled] = useState<Settled<T> | null>(null)
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    let cancelled = false
    loadRef
      .current()
      .then((data): Settled<T> => ({ key, ok: true, data }))
      .catch((e: unknown): Settled<T> => ({ key, ok: false, message: e instanceof Error ? e.message : "Something went wrong" }))
      .then((next) => {
        if (!cancelled) setSettled(next)
      })
    return () => {
      cancelled = true
    }
  }, [key])

  if (!settled || settled.key !== key) return { status: "loading" }
  return settled.ok ? { status: "ready", data: settled.data } : { status: "error", message: settled.message }
}
