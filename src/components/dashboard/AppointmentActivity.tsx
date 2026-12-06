import { CircleAlert } from "lucide-react"
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useAppointmentActivity } from "@/hooks/useAppointmentActivity"

const axisTick = { fill: "var(--muted-foreground)", fontSize: 12 }

export function AppointmentActivity() {
  const state = useAppointmentActivity()
  const isEmpty =
    state.status === "ready" && state.days.every((d) => d.scheduled + d.completed + d.missed === 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Appointment activity</CardTitle>
        <CardDescription>Last 7 days (Manila time), cancelled excluded</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-64 w-full">
          {state.status === "loading" && (
            <div className="h-full w-full animate-pulse rounded-lg bg-muted" role="status" aria-label="Loading appointment activity" />
          )}

          {state.status === "error" && (
            <p role="alert" className="flex h-full items-center justify-center gap-2 text-sm text-destructive">
              <CircleAlert className="size-4 shrink-0" aria-hidden />
              <span>Couldn't load appointment activity. {state.message}</span>
            </p>
          )}

          {isEmpty && (
            <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
              No appointments in the last 7 days.
            </p>
          )}

          {state.status === "ready" && !isEmpty && (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={state.days} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} />
                <YAxis width={28} allowDecimals={false} tickLine={false} axisLine={false} tick={axisTick} />
                <Tooltip
                  cursor={{ fill: "var(--muted)" }}
                  contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }}
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.fullLabel ?? ""}
                />
                <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12, color: "var(--muted-foreground)" }} />
                <Bar dataKey="scheduled" name="Scheduled" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="completed" name="Completed" fill="var(--chart-4)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="missed" name="Missed" fill="var(--destructive)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
