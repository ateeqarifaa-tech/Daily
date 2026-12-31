/** Turning day summaries into the figures and chart points on the Progress screen. */
import { addDays, mondayOf, type ISODate } from './dates'

export interface Point { date: ISODate; value: number | null }

export const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)

export function describe(points: Point[]) {
  const p = points.filter((x): x is { date: ISODate; value: number } => x.value != null)
  if (!p.length) return null
  let best = p[0], worst = p[0]
  for (const x of p) {
    if (x.value > best.value) best = x
    if (x.value < worst.value) worst = x
  }
  const total = p.reduce((s, x) => s + x.value, 0)
  return { count: p.length, average: total / p.length, total, best, worst }
}

/** Least-squares slope per week. Needs five recorded days before it says anything. */
export function trend(points: Point[]): number | null {
  const p = points.map((x, i) => [i, x.value] as const).filter((x): x is readonly [number, number] => x[1] != null)
  if (p.length < 5) return null
  const mx = mean(p.map(x => x[0]))!, my = mean(p.map(x => x[1]))!
  let a = 0, b = 0
  for (const [x, y] of p) { a += (x - mx) * (y - my); b += (x - mx) ** 2 }
  return b ? (a / b) * 7 : 0
}

/** Weekly averages keep long ranges readable. Weeks with nothing recorded stay empty. */
export function byWeek(points: Point[]): Point[] {
  const w = new Map<ISODate, number[]>()
  for (const p of points) {
    const k = mondayOf(p.date)
    if (!w.has(k)) w.set(k, [])
    if (p.value != null) w.get(k)!.push(p.value)
  }
  return [...w].map(([date, v]) => ({ date, value: mean(v) }))
}
export const LONG_RANGE = 120

export type RangeKey = '7' | '30' | '90' | '180' | '365' | 'all' | 'custom'
export function rangeFrom(key: RangeKey, today: ISODate, first: ISODate, custom: { from: ISODate; to: ISODate }): { from: ISODate; to: ISODate } {
  if (key === 'custom') return custom.from <= custom.to ? custom : { from: custom.to, to: custom.from }
  if (key === 'all') return { from: first < today ? first : today, to: today }
  return { from: addDays(today, 1 - Number(key)), to: today }
}
