import { formatPlainDate, isValidPlainDate, todayDateKey } from "@/lib/datetime"

/** Reporting periods. All boundaries are Manila calendar days, start and end inclusive. */
export const REPORT_PRESETS = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "this-month", label: "This month" },
  { value: "previous-month", label: "Previous month" },
] as const

export const DEFAULT_PRESET = "30d"
/** Longest custom range accepted; keeps trend queries bounded. */
export const MAX_RANGE_DAYS = 366

export interface ReportRange {
  kind: "preset" | "custom"
  /** The preset value, or "" for a custom range. */
  preset: string
  /** Manila calendar dates, YYYY-MM-DD, inclusive. */
  start: string
  end: string
}

const pad = (n: number) => String(n).padStart(2, "0")

/** Adds days to a YYYY-MM-DD date (calendar arithmetic only, no time zone involved). */
export function shiftDateKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** Whole days from a to b (b - a) for YYYY-MM-DD dates. */
function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number)
  const [by, bm, bd] = b.split("-").map(Number)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000)
}

/** Number of calendar days in the range, inclusive. */
export const rangeLength = (start: string, end: string) => daysBetween(start, end) + 1

function monthRange(year: number, month: number): { start: string; end: string } {
  // Day 0 of the next month is the last day of this one; Date.UTC also handles year rollover and leap years.
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const key = new Date(Date.UTC(year, month - 1, 1))
  return { start: `${key.getUTCFullYear()}-${pad(key.getUTCMonth() + 1)}-01`, end: `${key.getUTCFullYear()}-${pad(key.getUTCMonth() + 1)}-${pad(last)}` }
}

/** The dates a preset covers, relative to today's Manila date. */
export function presetRange(preset: string, today: string = todayDateKey()): { start: string; end: string } {
  const [y, m] = today.split("-").map(Number)
  switch (preset) {
    case "7d":
      return { start: shiftDateKey(today, -6), end: today }
    case "90d":
      return { start: shiftDateKey(today, -89), end: today }
    case "this-month":
      return monthRange(y, m)
    case "previous-month":
      return monthRange(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1)
    default:
      return { start: shiftDateKey(today, -29), end: today }
  }
}

/** Why a custom range is not acceptable, or null when it is. */
export function validateCustomRange(start: string, end: string): string | null {
  if (!isValidPlainDate(start) || !isValidPlainDate(end)) return "Enter a valid start and end date."
  if (end < start) return "The end date must be on or after the start date."
  if (rangeLength(start, end) > MAX_RANGE_DAYS) return `Choose a range of ${MAX_RANGE_DAYS} days or fewer.`
  return null
}

/**
 * The reporting period described by the URL. A valid ?start=&end= pair wins, then ?range=,
 * otherwise the default. Anything invalid is ignored rather than shown.
 */
export function parseReportRange(params: URLSearchParams, today: string = todayDateKey()): ReportRange {
  const start = params.get("start")
  const end = params.get("end")
  if (start && end && validateCustomRange(start, end) === null) {
    return { kind: "custom", preset: "", start, end }
  }
  const raw = params.get("range")
  const preset = REPORT_PRESETS.some((p) => p.value === raw) ? (raw as string) : DEFAULT_PRESET
  return { kind: "preset", preset, ...presetRange(preset, today) }
}

/** "Nov 1, 2026 – Nov 30, 2026", or a single date for a one-day range. */
export function formatRangeLabel(start: string, end: string): string {
  return start === end ? formatPlainDate(start) : `${formatPlainDate(start)} – ${formatPlainDate(end)}`
}

// ---------- Trend buckets ----------

export type Granularity = "day" | "month"
/** Ranges up to this many days are charted per day, longer ones per month. */
const DAILY_LIMIT_DAYS = 92

export const trendGranularity = (start: string, end: string): Granularity =>
  rangeLength(start, end) <= DAILY_LIMIT_DAYS ? "day" : "month"

export interface TrendPoint {
  /** YYYY-MM-DD (day) or YYYY-MM (month) */
  key: string
  label: string
  fullLabel: string
  count: number
}

const shortDay = (key: string) => {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" })
}
const monthLabel = (key: string, style: "short" | "long") => {
  const [y, m] = key.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { timeZone: "UTC", month: style, year: "numeric" })
}

/**
 * Counts Manila day keys (YYYY-MM-DD) into one bucket per day or month of the range, including
 * empty buckets. Keys outside the range are ignored.
 */
export function buildTrend(start: string, end: string, dayKeys: string[]): { granularity: Granularity; points: TrendPoint[] } {
  const granularity = trendGranularity(start, end)
  const points: TrendPoint[] = []

  if (granularity === "day") {
    for (let key = start; key <= end; key = shiftDateKey(key, 1)) {
      points.push({ key, label: shortDay(key), fullLabel: formatPlainDate(key), count: 0 })
    }
  } else {
    let [y, m] = start.split("-").map(Number)
    const [ey, em] = end.split("-").map(Number)
    while (y < ey || (y === ey && m <= em)) {
      const key = `${y}-${pad(m)}`
      points.push({ key, label: monthLabel(key, "short"), fullLabel: monthLabel(key, "long"), count: 0 })
      if (m === 12) {
        y += 1
        m = 1
      } else m += 1
    }
  }

  const index = new Map(points.map((p, i) => [p.key, i]))
  for (const day of dayKeys) {
    if (day < start || day > end) continue
    const i = index.get(granularity === "day" ? day : day.slice(0, 7))
    if (i !== undefined) points[i].count += 1
  }
  return { granularity, points }
}
