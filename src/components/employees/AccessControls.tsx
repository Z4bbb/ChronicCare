import { useRef, useState } from "react"
import { CircleAlert, Loader2 } from "lucide-react"
import { ROLES, ROLE_LABELS } from "@/auth/roles"
import { Button } from "@/components/ui/button"
import {
  EmployeeAccessError,
  openTaskCount,
  roleLabel,
  updateEmployeeAccess,
  type AccessChange,
  type EmployeeRow,
  type EmployeeWorkload,
} from "@/lib/employees"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30 sm:w-auto"
const GENERIC = "Couldn't save the change. Please try again."

interface Props {
  employee: EmployeeRow
  workload: EmployeeWorkload
  /** The signed-in owner's own account: the database rejects changing it, so the controls are off. */
  isSelf: boolean
  /** Called after the database accepted the change (or reported there was nothing to change). */
  onChanged: (message: string) => void
}

type Pending = { kind: "role"; role: string } | { kind: "status"; active: boolean }

function roleImpact(from: string, to: string): string {
  if (to === "owner") return "Owners can change roles and activate or deactivate every account."
  if (from === "owner") return "They lose the ability to change roles and account status. Their assigned work is not changed."
  if (to === "employee") return "They lose access to management pages and see only the work assigned to them. Their assigned work is not changed."
  return "They gain access to management pages (patients, tasks, appointments and reports for everyone)."
}

/** Owner-only role and status controls with an explicit confirmation step. Rendered only for owners. */
export function AccessControls({ employee, workload, isSelf, onChanged }: Props) {
  const [roleChoice, setRoleChoice] = useState(employee.role)
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false) // blocks a second request fired before React re-renders
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    if (!pending || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const change: AccessChange = pending.kind === "role" ? { role: pending.role } : { isActive: pending.active }
    try {
      const result = await updateEmployeeAccess(employee.id, change)
      setPending(null)
      onChanged(
        !result.changed
          ? "No change was needed: the account already had these settings."
          : pending.kind === "role"
            ? `${employee.fullName} is now ${roleLabel(result.role)}.`
            : result.isActive
              ? `${employee.fullName}'s account was reactivated.`
              : `${employee.fullName}'s account was deactivated.`
      )
    } catch (e) {
      setError(e instanceof EmployeeAccessError ? e.message : GENERIC)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const roleChanged = roleChoice !== employee.role

  return (
    <section aria-labelledby="access-heading" className="flex flex-col gap-3 rounded-lg border p-3">
      <h3 id="access-heading" className="text-sm font-medium">
        Access
      </h3>

      {isSelf && (
        <p className="text-xs text-muted-foreground">You can't change your own role or deactivate your own account.</p>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Role
          <select
            className={selectClass}
            value={roleChoice}
            disabled={isSelf || busy || pending !== null}
            onChange={(e) => setRoleChoice(e.target.value)}
          >
            {!ROLES.some((r) => r === employee.role) && <option value={employee.role}>{roleLabel(employee.role)}</option>}
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isSelf || busy || pending !== null || !roleChanged}
          onClick={() => {
            setError(null)
            setPending({ kind: "role", role: roleChoice })
          }}
        >
          Change role…
        </Button>
        <Button
          type="button"
          variant={employee.isActive ? "destructive" : "outline"}
          size="sm"
          disabled={(isSelf && employee.isActive) || busy || pending !== null}
          onClick={() => {
            setError(null)
            setPending({ kind: "status", active: !employee.isActive })
          }}
        >
          {employee.isActive ? "Deactivate account…" : "Reactivate account…"}
        </Button>
      </div>

      {pending && (
        <div role="alertdialog" aria-labelledby="confirm-heading" aria-describedby="confirm-body" className="flex flex-col gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
          <p id="confirm-heading" className="font-medium">
            {pending.kind === "role"
              ? `Change ${employee.fullName}'s role from ${roleLabel(employee.role)} to ${roleLabel(pending.role)}?`
              : pending.active
                ? `Reactivate ${employee.fullName}'s account?`
                : `Deactivate ${employee.fullName}'s account?`}
          </p>
          <div id="confirm-body" className="text-muted-foreground">
            {pending.kind === "role" && <p>{roleImpact(employee.role, pending.role)}</p>}
            {pending.kind === "status" && pending.active && <p>They will be able to sign in again and see the work assigned to them.</p>}
            {pending.kind === "status" && !pending.active && (
              <>
                <p>
                  They will no longer be able to sign in or see any records, and they will not appear in assignment lists, reminders or
                  notifications.
                </p>
                <p className="mt-1">
                  Nothing is reassigned or deleted: they keep {workload.activePatients} active patient assignment
                  {workload.activePatients === 1 ? "" : "s"}, {openTaskCount(workload)} open task{openTaskCount(workload) === 1 ? "" : "s"} and{" "}
                  {workload.upcomingAppointments} upcoming appointment{workload.upcomingAppointments === 1 ? "" : "s"}. Reassign that work
                  separately so it is not left with an inactive account.
                </p>
              </>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="button" size="sm" variant={pending.kind === "status" && !pending.active ? "destructive" : "default"} disabled={busy} onClick={() => void confirm()}>
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {busy ? "Saving…" : "Confirm"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setPending(null)
                setRoleChoice(employee.role)
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </p>
      )}
    </section>
  )
}
