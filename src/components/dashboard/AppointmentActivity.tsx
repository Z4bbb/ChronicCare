import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { appointmentActivity } from "@/data/placeholder"

export function AppointmentActivity() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Appointment activity</CardTitle>
        <CardDescription>Scheduled vs. completed this week</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={appointmentActivity} barGap={4}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
              <YAxis width={28} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
              <Tooltip
                cursor={{ fill: "var(--muted)" }}
                contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }}
              />
              <Bar dataKey="scheduled" name="Scheduled" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
              <Bar dataKey="completed" name="Completed" fill="var(--chart-4)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-3 flex items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-chart-2" />Scheduled</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-chart-4" />Completed</span>
        </div>
      </CardContent>
    </Card>
  )
}
