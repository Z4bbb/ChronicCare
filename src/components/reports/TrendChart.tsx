import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import type { Trend } from "@/lib/reports"

const axisTick = { fill: "var(--muted-foreground)", fontSize: 12 }

interface Props {
  trend: Trend
  /** Series name shown in the tooltip, e.g. "Completed". */
  name: string
  /** A CSS colour, e.g. var(--chart-4). */
  color: string
}

/** One bar per day (or per month for long ranges). Empty buckets are included so gaps are visible. */
export function TrendChart({ trend, name, color }: Props) {
  const total = trend.points.reduce((sum, p) => sum + p.count, 0)
  return (
    <div
      className="h-56 w-full"
      role="img"
      aria-label={`${name} per ${trend.granularity}: ${total} in total across ${trend.points.length} ${trend.granularity === "day" ? "days" : "months"}`}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={trend.points}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={24} />
          <YAxis width={28} allowDecimals={false} tickLine={false} axisLine={false} tick={axisTick} />
          <Tooltip
            cursor={{ fill: "var(--muted)" }}
            contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }}
            labelFormatter={(_, payload) => payload?.[0]?.payload?.fullLabel ?? ""}
          />
          <Bar dataKey="count" name={name} fill={color} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
