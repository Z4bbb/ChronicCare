import { humanize } from "@/lib/datetime"
import { percent } from "@/lib/reports"

export interface BreakdownItem {
  key: string
  count: number
  /** A CSS colour, e.g. var(--chart-2). */
  color: string
}

/**
 * A proportional bar plus a list with counts and percentages of `total`.
 * Percentages are rounded to one decimal, so they can differ from 100 by rounding.
 */
export function StatusBreakdown({ items, total, noun }: { items: BreakdownItem[]; total: number; noun: string }) {
  if (total === 0) return <p className="py-4 text-sm text-muted-foreground">No {noun} in this period.</p>

  const summary = items.map((i) => `${humanize(i.key)} ${i.count}`).join(", ")
  return (
    <div className="flex flex-col gap-3">
      <div
        role="img"
        aria-label={`${noun}: ${summary}`}
        className="flex h-3 w-full overflow-hidden rounded-full bg-muted"
      >
        {items
          .filter((i) => i.count > 0)
          .map((i) => (
            <div key={i.key} style={{ width: `${(i.count / total) * 100}%`, backgroundColor: i.color }} />
          ))}
      </div>
      <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {items.map((i) => (
          <li key={i.key} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: i.color }} aria-hidden />
              <span className="truncate">{humanize(i.key)}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              {i.count.toLocaleString()} <span className="text-xs text-muted-foreground">({percent(i.count, total)}%)</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
