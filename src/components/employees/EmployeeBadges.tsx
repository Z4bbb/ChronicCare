import { Badge } from "@/components/ui/badge"
import { roleLabel } from "@/lib/employees"

export function RoleBadge({ role }: { role: string }) {
  return <Badge variant={role === "owner" ? "default" : role === "manager" ? "secondary" : "outline"}>{roleLabel(role)}</Badge>
}

/** Active/Inactive as text, so the state never relies on colour alone. */
export function EmployeeStatusBadge({ isActive }: { isActive: boolean }) {
  return <Badge variant={isActive ? "secondary" : "destructive"}>{isActive ? "Active" : "Inactive"}</Badge>
}
