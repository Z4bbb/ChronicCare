import { useAuth } from "@/auth/useAuth"
import { EmployeeStatusBadge, RoleBadge } from "@/components/employees/EmployeeBadges"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

/** Read-only view of the signed-in user's profile, from the auth context (no extra request). */
export function ProfileSection() {
  const { profile } = useAuth()
  if (!profile) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>My profile</CardTitle>
        <CardDescription>Your account details. To change your name, email or role, contact an owner.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Full name</dt>
            <dd className="mt-0.5 text-sm break-words">{profile.full_name}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Email</dt>
            <dd className="mt-0.5 text-sm break-all">{profile.email ?? <span className="text-muted-foreground">No email on file</span>}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Role</dt>
            <dd className="mt-0.5"><RoleBadge role={profile.role} /></dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Account status</dt>
            <dd className="mt-0.5"><EmployeeStatusBadge isActive={profile.is_active} /></dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  )
}
