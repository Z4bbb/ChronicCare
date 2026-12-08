export const TIME_ZONE = "Asia/Manila"

const PLAIN_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
})

// en-CA formats as YYYY-MM-DD.
const todayKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

/** Today's calendar date in Manila as YYYY-MM-DD. */
export function todayDateKey(now: Date = new Date()): string {
  return todayKeyFormatter.format(now)
}

/** True for a real calendar date written as YYYY-MM-DD (rejects e.g. 2026-02-31). */
export function isValidPlainDate(value: string): boolean {
  const m = PLAIN_DATE.exec(value)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const utc = new Date(Date.UTC(y, mo - 1, d))
  return utc.getUTCFullYear() === y && utc.getUTCMonth() === mo - 1 && utc.getUTCDate() === d
}

/** A timestamptz as Manila date + time, e.g. "Dec 8, 2026, 3:42 PM". Empty string if missing/invalid. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ""
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? "" : dateTimeFormatter.format(date)
}

/** A timestamptz's Manila calendar date only, e.g. "Dec 8, 2026". */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return ""
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-US", { timeZone: TIME_ZONE, year: "numeric", month: "short", day: "numeric" })
}

/**
 * A calendar date (YYYY-MM-DD, no time zone) as e.g. "Mar 4, 1985". The parts are
 * formatted in UTC so the day can never shift with the viewer's or Manila's offset.
 * Anything that isn't a plain date is returned unchanged.
 */
export function formatPlainDate(value: string | null | undefined): string {
  if (!value) return ""
  const m = PLAIN_DATE.exec(value)
  if (!m) return value
  const utc = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return utc.toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" })
}

/** Plain dates stay plain; full timestamps are shown in Manila time. For columns whose type isn't pinned down. */
export function formatDateOrDateTime(value: string | null | undefined): string {
  if (!value) return ""
  return PLAIN_DATE.test(value) ? formatPlainDate(value) : formatDateTime(value) || value
}

/** Whole years between a plain date of birth and today's date in Manila. Null if unparseable or in the future. */
export function calculateAge(dateOfBirth: string | null | undefined, now: Date = new Date()): number | null {
  const dob = dateOfBirth ? PLAIN_DATE.exec(dateOfBirth) : null
  const today = PLAIN_DATE.exec(todayKeyFormatter.format(now))
  if (!dob || !today) return null
  const [by, bm, bd] = [Number(dob[1]), Number(dob[2]), Number(dob[3])]
  const [ty, tm, td] = [Number(today[1]), Number(today[2]), Number(today[3])]
  let age = ty - by
  if (tm < bm || (tm === bm && td < bd)) age -= 1
  return age >= 0 ? age : null
}

/** "in_progress" -> "In progress". */
export function humanize(value: string): string {
  const text = value.replace(/_/g, " ").trim()
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : ""
}
