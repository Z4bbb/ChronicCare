import { describe, expect, it } from 'vitest'
import { calculateAge, formatDateTime, formatPlainDate, humanize, isValidPlainDate, todayDateKey } from '@/lib/datetime'
import { manilaDayStart } from '@/lib/appointments'
import { manilaInstant } from '@/lib/appointmentScheduling'
import { manilaParts } from '@/lib/appointmentUpdates'
import { buildTrend, parseReportRange, presetRange, validateCustomRange } from '@/lib/reportRange'

describe('Manila time', () => {
  it('starts a new day at 16:00 UTC', () => {
    expect(todayDateKey(new Date('2026-12-24T15:59:59Z'))).toBe('2026-12-24')
    expect(todayDateKey(new Date('2026-12-24T16:00:00Z'))).toBe('2026-12-25')
    expect(manilaDayStart('2026-12-31', 1)).toBe('2026-12-31T16:00:00.000Z')
  })

  it('converts a form date and time to an instant and back', () => {
    const instant = manilaInstant('2027-01-01', '00:30')!
    expect(instant.toISOString()).toBe('2026-12-31T16:30:00.000Z')
    expect(manilaParts(instant.toISOString())).toEqual({ date: '2027-01-01', time: '00:30' })
    expect(manilaInstant('2026-02-30', '10:00')).toBeNull()
    expect(manilaInstant('2026-02-01', '24:00')).toBeNull()
  })

  it('formats dates, and nothing for missing or broken ones', () => {
    expect(formatDateTime('2026-12-08T07:42:00Z')).toMatch(/^Dec 8, 2026, 3:42\sPM$/)
    expect(formatPlainDate('1985-03-04')).toBe('Mar 4, 1985')
    expect([formatDateTime(null), formatDateTime('nonsense'), formatPlainDate(undefined)]).toEqual(['', '', ''])
  })
})

it('accepts only real calendar dates', () => {
  expect(['2028-02-29', '2026-02-29', '2026-13-01', '2026-1-1', ''].map(isValidPlainDate)).toEqual([true, false, false, false, false])
})

it('counts age up to the birthday in Manila', () => {
  const now = new Date('2026-12-24T16:00:00Z') // already the 25th in Manila
  expect(calculateAge('1960-12-25', now)).toBe(66)
  expect(calculateAge('1960-12-26', now)).toBe(65)
  expect(calculateAge('2027-01-01', now)).toBeNull()
})

it('makes database values readable', () => expect(humanize('in_progress')).toBe('In progress'))

describe('report periods', () => {
  it('covers whole months, across a new year and leap years', () => {
    expect(presetRange('previous-month', '2027-01-15')).toEqual({ start: '2026-12-01', end: '2026-12-31' })
    expect(presetRange('this-month', '2028-02-10')).toEqual({ start: '2028-02-01', end: '2028-02-29' })
    expect(presetRange('7d', '2026-03-03')).toEqual({ start: '2026-02-25', end: '2026-03-03' })
  })

  it('refuses reversed, broken and overlong ranges', () => {
    expect(validateCustomRange('2026-01-01', '2027-01-01')).toBeNull()
    expect(validateCustomRange('2026-01-01', '2027-01-02')).toMatch(/366 days/)
    expect(validateCustomRange('2026-01-02', '2026-01-01')).toMatch(/on or after/)
    expect(validateCustomRange('2026-02-30', '2026-03-01')).toMatch(/valid/)
  })

  it('falls back to 30 days when the address is wrong', () => {
    const range = parseReportRange(new URLSearchParams('range=forever&start=2026-05-05&end=bad'), '2026-12-25')
    expect(range).toEqual({ kind: 'preset', preset: '30d', start: '2026-11-26', end: '2026-12-25' })
  })

  it('counts per day, or per month for long ranges, including empty ones', () => {
    const days = buildTrend('2026-02-27', '2026-03-01', ['2026-03-01', '2026-03-01', '2026-03-02'])
    expect(days.points.map((p) => p.count)).toEqual([0, 0, 2])
    const months = buildTrend('2026-11-15', '2027-02-20', ['2027-01-31'])
    expect(months.granularity).toBe('month')
    expect(months.points.map((p) => [p.key, p.count])).toEqual([['2026-11', 0], ['2026-12', 0], ['2027-01', 1], ['2027-02', 0]])
  })
})
