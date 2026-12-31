/**
 * Calendar-date helpers.
 *
 * A day in DAILY. is always a plain local calendar date, 'YYYY-MM-DD'. All arithmetic is done on
 * that date at UTC midnight, so clock changes (which only affect wall-clock time) can never move a
 * record to a different day.
 */
export type ISODate = string

const DAY = 86_400_000
const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(key: string, make: () => Intl.DateTimeFormat) {
  let f = formatters.get(key)
  if (!f) formatters.set(key, (f = make()))
  return f
}

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

function zoned(tz: string, at: number) {
  const f = formatter('z' + tz, () =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }))
  const p: Record<string, string> = {}
  for (const x of f.formatToParts(at)) p[x.type] = x.value
  return p
}

/** The calendar date it is right now in a time zone. */
export function todayIn(tz: string, at = Date.now()): ISODate {
  const p = zoned(tz, at)
  return `${p.year}-${p.month}-${p.day}`
}

/** Wall-clock hour and minute right now in a time zone. */
export function clockIn(tz: string, at = Date.now()) {
  const p = zoned(tz, at)
  return { hour: Number(p.hour), minute: Number(p.minute) }
}

export function isISODate(s: unknown): s is ISODate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const t = Date.parse(s + 'T00:00:00Z')
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s
}

const ms = (d: ISODate) => Date.parse(d + 'T00:00:00Z')
const iso = (t: number): ISODate => new Date(t).toISOString().slice(0, 10)

export const addDays = (d: ISODate, n: number): ISODate => iso(ms(d) + n * DAY)
export const daysBetween = (a: ISODate, b: ISODate) => Math.round((ms(b) - ms(a)) / DAY)
/** 1 = Monday … 7 = Sunday. */
export const weekday = (d: ISODate) => new Date(ms(d)).getUTCDay() || 7
export const mondayOf = (d: ISODate): ISODate => addDays(d, 1 - weekday(d))
export const monthOf = (d: ISODate) => d.slice(0, 7)

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + n, 1))
  return t.toISOString().slice(0, 7)
}
export function daysInMonth(month: string): ISODate[] {
  return dateRange(`${month}-01`, addDays(`${addMonths(month, 1)}-01`, -1))
}
export function dateRange(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = []
  for (let t = ms(from), end = ms(to); t <= end; t += DAY) out.push(iso(t))
  return out
}

export type DateFormat = 'long' | 'dmy' | 'mdy' | 'ymd'

export function formatDate(d: ISODate, style: DateFormat = 'long'): string {
  const [y, m, day] = d.split('-')
  if (style === 'dmy') return `${day}/${m}/${y}`
  if (style === 'mdy') return `${m}/${day}/${y}`
  if (style === 'ymd') return d
  return text(d, { day: 'numeric', month: 'short', year: 'numeric' })
}
export function text(d: ISODate, o: Intl.DateTimeFormatOptions): string {
  return formatter(JSON.stringify(o), () => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o })).format(ms(d))
}
export const monthName = (month: string) => text(`${month}-01`, { month: 'long', year: 'numeric' })
