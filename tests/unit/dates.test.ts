import { describe, expect, it } from 'vitest'
import { addDays, addMonths, clockIn, dateRange, daysInMonth, isISODate, mondayOf, todayIn, weekday } from '../../src/lib/dates'

const at = (s: string) => Date.parse(s)
describe('what day it is', () => {
  it('rolls over at midnight in London, winter and summer', () => {
    expect(todayIn('Europe/London', at('2026-12-31T23:59:59Z'))).toBe('2026-12-31')
    expect(todayIn('Europe/London', at('2027-01-01T00:00:00Z'))).toBe('2027-01-01')
    expect(todayIn('Europe/London', at('2027-07-01T22:59:59Z'))).toBe('2027-07-01')
    expect(todayIn('Europe/London', at('2027-07-01T23:00:00Z'))).toBe('2027-07-02')
  })
  it('handles both clock changes: every hour of the 23 and 25 hour days maps to the right date', () => {
    for (const [d, hours, start] of [['2027-03-28', 23, '2027-03-28T00:00:00Z'], ['2027-10-31', 25, '2027-10-30T23:00:00Z']] as const) {
      const t = at(start)
      expect(todayIn('Europe/London', t - 1)).toBe(addDays(d, -1))
      for (let h = 0; h < hours; h++) expect(todayIn('Europe/London', t + h * 3600e3)).toBe(d)
      expect(todayIn('Europe/London', t + hours * 3600e3)).toBe(addDays(d, 1))
    }
  })
  it('uses the chosen zone', () => {
    expect(todayIn('Asia/Karachi', at('2026-12-31T20:00:00Z'))).toBe('2027-01-01')
    expect(todayIn('America/New_York', at('2027-01-01T03:00:00Z'))).toBe('2026-12-31')
    expect(clockIn('Europe/London', at('2027-07-01T23:05:00Z'))).toEqual({ hour: 0, minute: 5 })
  })
})
describe('date arithmetic', () => {
  it('never skips or repeats a day across clock changes, leap days and new year', () => {
    const r = dateRange('2027-01-01', '2028-12-31')
    expect(r).toHaveLength(365 + 366)
    expect(new Set(r).size).toBe(r.length)
    expect(r).toContain('2028-02-29')
  })
  it('knows weeks and months', () => {
    expect(weekday('2026-12-31')).toBe(4)
    expect(mondayOf('2027-01-03')).toBe('2026-12-28')
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -13)).toBe('2025-12')
    expect(daysInMonth('2028-02')).toHaveLength(29)
  })
  it('rejects impossible dates', () => {
    for (const d of ['2027-02-29', '2027-13-01', '27-01-01', '', null]) expect(isISODate(d)).toBe(false)
  })
})
