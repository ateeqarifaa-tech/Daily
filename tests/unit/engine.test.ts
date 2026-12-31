import { describe, expect, it } from 'vitest'
import { addDays, dateRange } from '../../src/lib/dates'
import { blankHabit, DEFAULT_SETTINGS } from '../../src/lib/defaults'
import { band, badgesEarned, buildPlan, earnedXp, isDone, medalFor, streakOf, summarise, toPlanItem, weeklyStreak, type DayData, type DaySummary } from '../../src/lib/engine'
import { byWeek, describe as stats, trend } from '../../src/lib/stats'
import type { Habit, HabitEntry, Priority } from '../../src/lib/types'

const D = '2026-12-30' // a Wednesday
const entry = (habit_id: string, p: Partial<HabitEntry> = {}): HabitEntry => ({ id: `${D}:${habit_id}`, date: D, habit_id, done: false, value: null, extras: {}, updated_at: 1, deleted: false, ...p })
const prio = (position: number, title: string, done: boolean): Priority => ({ id: `${D}:${position}`, date: D, position, title, notes: '', done, updated_at: 1, deleted: false })
const day = (habits: Habit[], entries: HabitEntry[] = [], priorities: Priority[] = []): DayData => ({
  date: D, plan: buildPlan(habits, D), entries: new Map(entries.map(e => [e.habit_id, e])), prayers: new Map(), priorities, journal: null, xp: [],
})
const ex = { excluded: [] as string[] }
const h = (id: string, p: Partial<Habit> = {}) => blankHabit(id, { name: id, category: 'environment', ...p })

describe('daily completion', () => {
  it('15 of 20 is 75%', () => {
    const hs = Array.from({ length: 20 }, (_, i) => h('h' + i))
    expect(summarise(day(hs, hs.slice(0, 15).map(x => entry(x.id, { done: true }))), ex).overall).toEqual({ done: 15, total: 20, pct: 75 })
  })
  it('optional, paused, deleted and unscheduled habits never lower it', () => {
    const hs = [h('a'), h('b', { optional: true }), h('c', { active: false }), h('d', { deleted: true }), h('e', { weekdays: [1, 2] })]
    expect(summarise(day(hs, [entry('a', { done: true })]), ex).overall).toEqual({ done: 1, total: 1, pct: 100 })
  })
  it('weekly habits count only on a day they are done', () => {
    const hs = [h('a'), h('w', { frequency: 'weekly', times_per_week: 3 })]
    expect(summarise(day(hs), ex).overall.total).toBe(1)
    expect(summarise(day(hs, [entry('w', { done: true })]), ex).overall).toEqual({ done: 1, total: 2, pct: 50 })
  })
  it('one habit with several inputs is one objective', () => {
    const e = entry('w', { done: true, extras: { type: 'Cardio', minutes: 40, notes: 'x' } })
    expect(summarise(day([h('w')], [e]), ex).overall.total).toBe(1)
  })
  it('keeps prayers and spiritual habits out of the overall figure', () => {
    const d = day([h('a'), h('q', { category: 'spiritual' })], [entry('q', { done: true })])
    d.prayers.set('fajr', true)
    const s = summarise(d, ex)
    expect(s.overall).toEqual({ done: 0, total: 1, pct: 0 })
    expect(s.prayers).toEqual({ done: 1, total: 5, pct: 20 })
  })
  it('honours excluded categories but still tallies them', () => {
    const s = summarise(day([h('a'), h('b', { category: 'physical' })], [entry('a', { done: true })]), { excluded: ['physical'] })
    expect(s.overall.pct).toBe(100)
    expect(s.categories.physical.pct).toBe(0)
  })
  it('counts written priorities only, and never the additional ones', () => {
    const s = summarise(day([], [], [prio(0, 'x', true), prio(1, 'y', false), prio(2, ' ', false), prio(3, 'extra', false)]), ex)
    expect(s.overall).toEqual({ done: 1, total: 2, pct: 50 })
  })
  it('has no percentage when nothing is scheduled', () => {
    const s = summarise(day([]), ex)
    expect(s.overall.pct).toBeNull()
    expect(band(s)).toBe('none')
  })
})

describe('targets', () => {
  const n = (p: Partial<Habit>, value: number | null) => isDone(toPlanItem(h('n', { kind: 'number', target: 100, ...p })), entry('n', { value }), [])
  it('min, max, range and record-only', () => {
    expect([n({}, 99), n({}, 100), n({}, null)]).toEqual([false, true, false])
    expect([n({ target_mode: 'max' }, 100), n({ target_mode: 'max' }, 101), n({ target_mode: 'max' }, null)]).toEqual([true, false, false])
    expect([n({ target_mode: 'log' }, 500)]).toEqual([false])
  })
  it('a calorie range is missed equally from below and above', () => {
    const r = { target: 2000, target_high: 2500, target_mode: 'range' as const }
    expect([n(r, 1999), n(r, 2000), n(r, 2500), n(r, 2501), n(r, 0)]).toEqual([false, true, true, false, false])
  })
})

describe('XP', () => {
  it('is not given for entering a number, only for reaching the target', () => {
    const s = [h('steps', { kind: 'number', target: 10000, xp: 20 })]
    expect(earnedXp(day(s, [entry('steps', { value: 6000 })])).size).toBe(0)
    expect(earnedXp(day(s, [entry('steps', { value: 10000 })])).get('steps')).toBe(20)
  })
  it('is never given for anything spiritual, whatever its settings say', () => {
    expect(earnedXp(day([h('q', { category: 'spiritual', xp: 50 })], [entry('q', { done: true })])).size).toBe(0)
  })
  it('top three needs all three', () => {
    const p = [h('p', { kind: 'auto', xp: 15 })]
    expect(earnedXp(day(p, [], [prio(0, 'a', true), prio(1, 'b', true)])).size).toBe(0)
    expect(earnedXp(day(p, [], [prio(0, 'a', true), prio(1, 'b', true), prio(2, 'c', true)])).get('p')).toBe(15)
  })
  it('medal levels change exactly at their thresholds', () => {
    const m = DEFAULT_SETTINGS.medals
    expect([0, 499, 500, 999, 1000, 1999, 2000, 9999].map(x => medalFor(x, m).name)).toEqual(['Bronze', 'Bronze', 'Silver', 'Silver', 'Gold', 'Gold', 'Platinum', 'Platinum'])
    expect(medalFor(750, m)).toMatchObject({ next: 1000, toNext: 250, progress: 0.5 })
  })
})

describe('streaks', () => {
  const run = (hits: string, grace: number) => {
    const from = '2026-12-07' // a Monday
    return streakOf(from, addDays(from, hits.length - 1), grace, d => (hits[dateRange(from, d).length - 1] === '1' ? 'hit' : hits[dateRange(from, d).length - 1] === '-' ? 'skip' : 'miss'))
  }
  it('counts, breaks, and remembers the longest and the total', () => expect(run('1110110', 0)).toEqual({ current: 2, longest: 3, total: 5 }))
  it('an unfinished today is not a miss', () => expect(run('1110', 0).current).toBe(3))
  it('one grace day a week bridges one gap, not two', () => {
    expect(run('1101111', 1).current).toBe(6)
    expect(run('1100111', 1).current).toBe(3)
  })
  it('grace renews each Monday', () => expect(run('1101111' + '1011111', 1).current).toBe(12))
  it('unscheduled days are passed over', () => expect(run('11--11', 0).current).toBe(4))
  it('weekly streaks count whole weeks and leave this week open', () => {
    expect(weeklyStreak(['2026-12-07', '2026-12-09', '2026-12-14', '2026-12-15'], '2026-12-22', 2)).toEqual({ current: 2, longest: 2, total: 2 })
    expect(weeklyStreak(['2026-12-07'], '2026-12-22', 1).current).toBe(0)
  })
})

describe('badges', () => {
  const mk = (n: number, pct: number, xp = 20): DaySummary[] => dateRange('2026-12-07', addDays('2026-12-07', n - 1)).map(date => ({ date, tracked: true, lines: [], overall: { done: 0, total: 1, pct }, categories: {}, prayers: { done: 0, total: 5, pct: 0 }, xp, habitsDone: 4 }))
  const get = (days: DaySummary[], o = {}) => badgesEarned({ days, today: days.at(-1)!.date, settings: DEFAULT_SETTINGS, steps: [], workouts: [], ...o })
  it('are dated to the day they were earned', () => {
    const b = get(mk(8, 80))
    expect(b.get('xp_first')).toBe('2026-12-11')
    expect(b.get('first_week')).toBe('2026-12-13')
    expect(b.get('streak_7')).toBe('2026-12-13')
    expect(b.has('streak_30')).toBe(false)
  })
  it('need real results, not just showing up', () => expect(get(mk(10, 20)).has('streak_7')).toBe(false))
  it('a first step count is not a personal best', () => {
    const steps = [5, 4, 3, 5, 5, 5, 5, 5, 6].map((v, i) => ({ date: addDays('2026-12-07', i), value: v * 1000 }))
    expect(get(mk(9, 80), { steps }).get('steps_best')).toBe('2026-12-15')
    expect(get(mk(9, 80), { steps: steps.slice(0, 8) }).has('steps_best')).toBe(false)
  })
})

describe('statistics', () => {
  const pts = [2, null, 4, 6, 8, 10].map((value, i) => ({ date: addDays('2026-12-07', i), value }))
  it('ignore empty days instead of treating them as zero', () => {
    expect(stats(pts)).toMatchObject({ count: 5, average: 6, total: 30, best: { value: 10 }, worst: { value: 2 } })
    expect(stats([{ date: D, value: null }])).toBeNull()
  })
  it('trend needs five days', () => {
    expect(trend(pts)!).toBeGreaterThan(0)
    expect(trend(pts.slice(0, 4))).toBeNull()
  })
  it('weekly averages', () => expect(byWeek([...pts, { date: '2026-12-14', value: 3 }])).toEqual([{ date: '2026-12-07', value: 6 }, { date: '2026-12-14', value: 3 }]))
})

describe('graph scales', () => {
  it('are round and always reach the highest value', async () => {
    const { niceTicks } = await import('../../src/pages/Progress')
    expect(niceTicks(13000)).toEqual([0, 5000, 10000, 15000])
    expect(niceTicks(8.5).at(-1)).toBeGreaterThanOrEqual(8.5)
    expect(niceTicks(0)).toEqual([0, 1])
    for (let v = 0.1; v < 1e6; v *= 1.7) expect(niceTicks(v).at(-1)!).toBeGreaterThanOrEqual(v * 0.999)
  })
})
