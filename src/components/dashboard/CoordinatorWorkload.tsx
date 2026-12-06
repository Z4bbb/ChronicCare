import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { coordinators } from "@/data/placeholder"

export function CoordinatorWorkload() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Coordinator workload</CardTitle>
        <CardDescription>Active patients per coordinator</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {coordinators.map((c) => {
          const pct = Math.round((c.patients / c.capacity) * 100)
          return (
            <div key={c.name} className="flex items-center gap-3">
              <Avatar size="sm">
                <AvatarFallback className="text-xs">{c.initials}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="truncate font-medium">{c.name}</span>
                  <span className="text-xs text-muted-foreground">{c.patients}/{c.capacity}</span>
                </div>
                <Progress value={pct} aria-label={`${c.name} workload`} />
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
