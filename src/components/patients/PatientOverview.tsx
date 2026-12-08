import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { calculateAge, formatDate, formatPlainDate } from "@/lib/datetime"
import type { PatientDetail } from "@/lib/patientDetail"
import { PatientStatusBadge } from "./badges"

const dash = <span className="text-muted-foreground">—</span>

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("")
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm break-words">{children}</dd>
    </div>
  )
}

export function PatientOverview({ patient: p }: { patient: PatientDetail }) {
  const age = calculateAge(p.dateOfBirth)
  const dob = formatPlainDate(p.dateOfBirth)
  const enrolled = formatPlainDate(p.enrollmentDate)

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Personal information</CardTitle>
          <CardDescription className="font-mono text-xs">{p.patientCode}</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Field label="Status"><PatientStatusBadge status={p.status} /></Field>
            <Field label="Date of birth">{dob || dash}</Field>
            <Field label="Age">{age !== null ? `${age} years` : dash}</Field>
            <Field label="Contact number">{p.contactNumber?.trim() || dash}</Field>
            <Field label="Email">{p.email?.trim() || dash}</Field>
            <Field label="Enrollment date">{enrolled || dash}</Field>
            <div className="sm:col-span-2">
              <Field label="Notes">
                {p.notes?.trim() ? <span className="whitespace-pre-line">{p.notes.trim()}</span> : dash}
              </Field>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Medical conditions</CardTitle>
        </CardHeader>
        <CardContent>
          {p.conditions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No conditions recorded.</p>
          ) : (
            <ul className="divide-y">
              {p.conditions.map((c) => (
                <li key={c.id} className="py-2 first:pt-0 last:pb-0">
                  <Badge variant="secondary">{c.name}</Badge>
                  {c.description?.trim() && <p className="mt-1 text-sm text-muted-foreground">{c.description.trim()}</p>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{p.coordinators.length > 1 ? "Care coordinators" : "Care coordinator"}</CardTitle>
          <CardDescription>Active assignments</CardDescription>
        </CardHeader>
        <CardContent>
          {p.coordinators.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active coordinator assigned.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {p.coordinators.map((c) => (
                <li key={c.assignmentId} className="flex items-center gap-3">
                  <Avatar size="sm">
                    <AvatarFallback className="text-xs">{c.name ? initials(c.name) : "?"}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{c.name ?? "Coordinator unavailable"}</p>
                    {c.assignedAt && (
                      <p className="text-xs text-muted-foreground">
                        Assigned {formatDate(c.assignedAt)}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
