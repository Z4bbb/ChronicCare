import { useRef, useState } from "react"
import { CircleAlert, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useAsyncResult } from "@/hooks/useAsyncResult"
import { CoordinatorChangeError, reassignCoordinator } from "@/lib/patientDetail"
import { fetchCoordinatorOptions } from "@/lib/patients"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"

const GENERIC = "We couldn't change the care coordinator. Please try again."

interface Props {
  patientId: string
  /** The active coordinator's profile id, or null when unassigned. */
  currentEmployeeId: string | null
  onCancel: () => void
  /** Called after the database accepted the change; the parent reloads the patient. */
  onSaved: (message: string) => void
}

/** Owner/manager control: pick a different active employee, or remove the coordinator. */
export function CoordinatorEditor({ patientId, currentEmployeeId, onCancel, onSaved }: Props) {
  const [attempt, setAttempt] = useState(0)
  const options = useAsyncResult(`coordinator-options:${attempt}`, fetchCoordinatorOptions)
  const [selected, setSelected] = useState(currentEmployeeId ?? "")
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false) // blocks a second request fired before React re-renders
  const [error, setError] = useState<string | null>(null)

  async function run(employeeId: string | null, successMessage: string) {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setError(null)
    try {
      await reassignCoordinator(patientId, employeeId)
      onSaved(successMessage)
    } catch (e) {
      setError(e instanceof CoordinatorChangeError ? e.message : GENERIC)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  if (options.status === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Loading coordinators…
      </p>
    )
  }

  if (options.status === "error") {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
        <span className="flex items-start gap-2">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Couldn't load coordinators.
        </span>
        <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    )
  }

  const choices = options.data
  // A coordinator who is no longer an active employee isn't in the list, so nothing is preselected.
  const value = choices.some((c) => c.id === selected) ? selected : ""
  const unchanged = value === "" || value === currentEmployeeId
  const chosenLabel = choices.find((c) => c.id === value)?.label

  return (
    <div className="flex flex-col gap-3">
      {choices.length === 0 ? (
        <p className="text-sm text-muted-foreground">No active care coordinators are available.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="coordinator-select" className="text-sm font-medium">
            {currentEmployeeId ? "New care coordinator" : "Care coordinator"}
          </label>
          <select
            id="coordinator-select"
            className={selectClass}
            value={value}
            disabled={saving}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="" disabled>
              Select a coordinator
            </option>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
                {c.id === currentEmployeeId ? " (current)" : ""}
              </option>
            ))}
          </select>
        </div>
      )}

      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={saving || unchanged}
          onClick={() =>
            run(
              value,
              currentEmployeeId
                ? `Care coordinator changed to ${chosenLabel ?? "the selected employee"}.`
                : `Care coordinator assigned: ${chosenLabel ?? "the selected employee"}.`
            )
          }
        >
          {saving && <Loader2 className="animate-spin" aria-hidden />}
          {saving ? "Saving…" : "Save"}
        </Button>
        {currentEmployeeId && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={() => {
              if (window.confirm("Remove the care coordinator from this patient? The assignment history is kept.")) {
                void run(null, "Care coordinator removed.")
              }
            }}
          >
            Remove coordinator
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
