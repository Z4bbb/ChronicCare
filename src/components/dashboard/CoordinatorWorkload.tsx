import { CircleAlert } from "lucide-react"
import { useAuth } from "@/auth/useAuth"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { useCoordinatorWorkload } from "@/hooks/useCoordinatorWorkload"

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("")
}

export function CoordinatorWorkload() {
  const { role } = useAuth()
  const state = useCoordinatorWorkload()
  const isEmployee = role === "employee"

  return (
    <Card>
      <CardHeader>
        <CardTitle>{isEmployee ? "My workload" : "Coordinator workload"}</CardTitle>
        <CardDescription>
          {isEmployee ? "Your active patients" : "Active patients per coordinator"}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {state.status === "loading" &&
          [0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3" role="status" aria-label="Loading workload">
              <div className="size-6 shrink-0 animate-pulse rounded-full bg-muted" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
                <div className="h-1.5 w-full animate-pulse rounded bg-muted" />
              </div>
            </div>
          ))}

        {state.status === "error" && (
          <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Couldn't load workload. {state.message}</span>
          </p>
        )}

        {state.status === "ready" && state.rows.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">No active patient assignments.</p>
        )}

        {state.status === "ready" &&
          (() => {
            const max = Math.max(...state.rows.map((r) => r.activePatients))
            return state.rows.map((row) => (
              <div key={row.employeeId} className="flex items-center gap-3">
                <Avatar size="sm">
                  <AvatarFallback className="text-xs">{getInitials(row.fullName)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                    <span className="truncate font-medium">{row.fullName}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {row.activePatients} {row.activePatients === 1 ? "patient" : "patients"}
                    </span>
                  </div>
                  <Progress value={(row.activePatients / max) * 100} aria-label={`${row.fullName} active patients`} />
                </div>
              </div>
            ))
          })()}
      </CardContent>
    </Card>
  )
}
