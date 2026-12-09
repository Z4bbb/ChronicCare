import { Input } from "@/components/ui/input"
import { REPORT_PRESETS, formatRangeLabel, type ReportRange } from "@/lib/reportRange"

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 sm:w-auto"

interface Props {
  /** The range in force, derived from the URL by the page. */
  range: ReportRange
  /** Why the last custom edit was not applied, or null. */
  error: string | null
  onPreset: (value: string) => void
  onCustom: (start: string, end: string) => void
}

/** Controlled entirely by `range`; every change goes through the URL, so there is one source of truth. */
export function PeriodSelector({ range, error, onPreset, onCustom }: Props) {
  return (
    <div className="mb-6 flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <select
          className={selectClass}
          value={range.kind === "custom" ? "custom" : range.preset}
          onChange={(e) => onPreset(e.target.value)}
          aria-label="Reporting period"
        >
          {REPORT_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
          <option value="custom">Custom range</option>
        </select>

        {range.kind === "custom" && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2 text-muted-foreground">
              From
              <Input
                type="date"
                value={range.start}
                max={range.end}
                onChange={(e) => onCustom(e.target.value, range.end)}
                className="w-auto"
              />
            </label>
            <label className="flex items-center gap-2 text-muted-foreground">
              To
              <Input
                type="date"
                value={range.end}
                min={range.start}
                onChange={(e) => onCustom(range.start, e.target.value)}
                className="w-auto"
              />
            </label>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Reporting period: <span className="font-medium text-foreground">{formatRangeLabel(range.start, range.end)}</span>{" "}
        (Manila time, both days included)
      </p>
    </div>
  )
}
