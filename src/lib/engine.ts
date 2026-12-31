/**
 * The scoring rules, as pure functions. Nothing here reads the clock, the screen or storage, so every
 * rule can be tested directly and always gives the same answer for the same records.
 */
import { addDays, dateRange, mondayOf, weekday, type ISODate } from './dates'
import { PRAYERS, PRIORITIES, SPIRITUAL, TOP_THREE } from './defaults'
import type {
  Habit, HabitCore, HabitEntry, JournalEntry, PlanItem, PrayerKey, Priority, SettingsData, XpTransaction,
} from './types'

export interface DayData {
  date: ISODate
  /** null when no record has been created for the day yet. */
  plan: PlanItem[] | null
  entries: Map<string, HabitEntry>
  prayers: Map<PrayerKey, boolean>
  priorities: Priority[]
  journal: JournalEntry | null
  xp: XpTransaction[]
}

/* ---------------------------------------------------------------- plans */

const CORE: (keyof HabitCore)[] = [
  'name', 'category', 'icon', 'kind', 'unit', 'target', 'target_high', 'target_mode', 'minutes',
  'frequency', 'times_per_week', 'optional', 'xp', 'builtin',
]
export function toPlanItem(h: Habit): PlanItem {
  const item: Record<string, unknown> = { id: h.id }
  for (const k of CORE) item[k] = h[k]
  if (h.category === SPIRITUAL) item.xp = 0
  return item as unknown as PlanItem
}
export const isScheduled = (h: Habit, date: ISODate) =>
  h.active && !h.deleted && (h.frequency === 'weekly' || h.weekdays.includes(weekday(date)))

/**
 * What a day's checklist should be. `keep` holds ids already recorded that day: they stay on the list
 * even if the habit has since been removed or paused, so recorded work never disappears.
 */
export function buildPlan(habits: Habit[], date: ISODate, keep: Set<string> = new Set(), previous: PlanItem[] = []): PlanItem[] {
  const before = new Map(previous.map(p => [p.id, p]))
  return [...habits]
    .sort((a, b) => a.sort - b.sort || (a.id < b.id ? -1 : 1))
    .filter(h => isScheduled(h, date) || keep.has(h.id))
    .map(h => (isScheduled(h, date) ? toPlanItem(h) : before.get(h.id) ?? toPlanItem(h)))
}

/* ----------------------------------------------------------- completion */

export function topThreeDone(priorities: Priority[]): boolean {
  const main = priorities.filter(p => p.position < TOP_THREE && p.title.trim())
  return main.length === TOP_THREE && main.every(p => p.done)
}

export function isDone(item: PlanItem, entry: HabitEntry | undefined, priorities: Priority[]): boolean {
  if (item.kind === 'auto') return topThreeDone(priorities)
  if (item.kind === 'check') return !!entry?.done
  const v = entry?.value
  if (v == null || item.target_mode === 'log' || item.target == null) return false
  if (item.target_mode === 'max') return v <= item.target
  if (item.target_mode === 'range') return v >= item.target && v <= (item.target_high ?? Infinity)
  return v >= item.target
}

/** 0–1, for progress bars only. It never earns XP by itself. */
export function progressOf(item: PlanItem, entry: HabitEntry | undefined): number {
  const v = entry?.value
  if (v == null || !item.target) return 0
  return Math.max(0, Math.min(1, v / (item.target_mode === 'range' ? item.target_high ?? item.target : item.target)))
}

export type NotCounted = 'optional' | 'weekly' | 'log'
export interface Line { id: string; name: string; category: string; done: boolean; counted: boolean; why?: NotCounted }
export interface Tally { done: number; total: number; pct: number | null }
export interface DaySummary {
  date: ISODate
  tracked: boolean
  lines: Line[]
  overall: Tally
  categories: Record<string, Tally>
  prayers: Tally
  xp: number
  habitsDone: number
}
const tally = (lines: Line[]): Tally => {
  const c = lines.filter(l => l.counted)
  const done = c.filter(l => l.done).length
  return { done, total: c.length, pct: c.length ? Math.round((done / c.length) * 100) : null }
}

export const hasEntry = (e: HabitEntry | undefined) =>
  !!e && !e.deleted && (e.done || e.value != null || Object.values(e.extras).some(v => v !== undefined && v !== ''))

/**
 * Work out a day.
 *  - Optional habits are never counted, so skipping one cannot lower the percentage.
 *  - Weekly habits count only on a day you do them.
 *  - Record-only numbers are never counted.
 *  - One habit is one objective, however many boxes it has.
 *  - Prayers and everything Spiritual are tallied separately and never reach the overall figure.
 */
export function summarise(day: DayData, settings: Pick<SettingsData, 'excluded'>): DaySummary {
  const lines: Line[] = []
  for (const item of day.plan ?? []) {
    const done = isDone(item, day.entries.get(item.id), day.priorities)
    let why: NotCounted | undefined
    if (item.kind === 'number' && (item.target_mode === 'log' || item.target == null)) why = 'log'
    else if (item.optional) why = 'optional'
    else if (item.frequency === 'weekly' && !done) why = 'weekly'
    lines.push({ id: item.id, name: item.name, category: item.category, done, counted: !why, why })
  }
  for (const p of day.priorities) {
    if (!p.title.trim()) continue
    const extra = p.position >= TOP_THREE
    lines.push({ id: p.id, name: p.title, category: PRIORITIES, done: p.done, counted: !extra, why: extra ? 'optional' : undefined })
  }
  const prayerLines: Line[] = PRAYERS.map(p => ({ id: p.key, name: p.name, category: SPIRITUAL, done: !!day.prayers.get(p.key), counted: true }))
  const categories: Record<string, Tally> = {}
  for (const c of new Set(lines.map(l => l.category))) categories[c] = tally(lines.filter(l => l.category === c))
  categories[SPIRITUAL] = tally([...prayerLines, ...lines.filter(l => l.category === SPIRITUAL)])

  const j = day.journal
  return {
    date: day.date,
    tracked:
      [...day.entries.values()].some(hasEntry) || [...day.prayers.values()].some(Boolean) ||
      day.priorities.some(p => p.title.trim()) || !!(j && (j.went_well || j.improve || j.achievement || j.notes)),
    lines,
    overall: tally(lines.filter(l => l.category !== SPIRITUAL && !settings.excluded.includes(l.category))),
    categories,
    prayers: tally(prayerLines),
    xp: day.xp.reduce((s, x) => s + x.amount, 0),
    habitsDone: lines.filter(l => l.done && l.category !== SPIRITUAL && l.category !== PRIORITIES).length,
  }
}

/* ------------------------------------------------------------------- XP */

/**
 * What the XP ledger should say for a day. The ledger is always corrected to match this, never added to,
 * so ticking, unticking, refreshing or syncing any number of times gives the same total.
 */
export function earnedXp(day: DayData): Map<string, number> {
  const out = new Map<string, number>()
  for (const item of day.plan ?? []) {
    if (item.category === SPIRITUAL || item.xp <= 0) continue
    if (isDone(item, day.entries.get(item.id), day.priorities)) out.set(item.id, item.xp)
  }
  return out
}

export const MEDALS = ['Bronze', 'Silver', 'Gold', 'Platinum'] as const
export function medalFor(xp: number, thresholds: readonly number[]) {
  let level = 0
  for (let i = 1; i < 4; i++) if (xp >= thresholds[i]) level = i
  const next = level < 3 ? thresholds[level + 1] : null
  const from = thresholds[level]
  return {
    level, name: MEDALS[level], next, toNext: next == null ? 0 : next - xp,
    progress: next == null ? 1 : Math.max(0, Math.min(1, (xp - from) / Math.max(1, next - from))),
  }
}

/* -------------------------------------------------------------- streaks */

export interface Streak { current: number; longest: number; total: number }
export type Mark = 'hit' | 'miss' | 'skip'

/**
 * Walk forward through days. Up to `grace` misses in each Monday–Sunday week are forgiven: they do not add
 * to the streak, but they do not end it. Today only counts once it is a hit, so an unfinished day is never a miss.
 */
export function streakOf(from: ISODate, today: ISODate, grace: number, mark: (d: ISODate) => Mark, reached?: { n: number; date?: ISODate }): Streak {
  let run = 0, longest = 0, total = 0, week = '', used = 0
  for (const d of from > today ? [] : dateRange(from, today)) {
    const w = mondayOf(d)
    if (w !== week) { week = w; used = 0 }
    const m = mark(d)
    if (m === 'hit') {
      run++; total++
      if (run > longest) longest = run
      if (reached && !reached.date && run >= reached.n) reached.date = d
    } else if (m === 'miss' && d !== today && run > 0) {
      if (used < grace) used++
      else run = 0
    }
  }
  return { current: run, longest, total }
}

/** Streak in whole weeks, for "n times a week" habits. */
export function weeklyStreak(doneDates: ISODate[], today: ISODate, times: number): Streak {
  const count = new Map<string, number>()
  for (const d of doneDates) count.set(mondayOf(d), (count.get(mondayOf(d)) ?? 0) + 1)
  if (!count.size) return { current: 0, longest: 0, total: 0 }
  const now = mondayOf(today)
  let run = 0, longest = 0, total = 0
  for (let w = [...count.keys()].sort()[0]; w <= now; w = addDays(w, 7)) {
    if ((count.get(w) ?? 0) >= times) { run++; total++; longest = Math.max(longest, run) }
    else if (w !== now) run = 0
  }
  return { current: run, longest, total }
}

/* --------------------------------------------------------------- badges */

export interface BadgeInput {
  days: DaySummary[] // tracked days, oldest first
  today: ISODate
  settings: Pick<SettingsData, 'badges' | 'streak_threshold' | 'grace_days'>
  steps: { date: ISODate; value: number }[] // oldest first
  workouts: ISODate[] // oldest first
}

/** Which badges the records support, and the day each was earned. */
export function badgesEarned({ days, today, settings, steps, workouts }: BadgeInput): Map<string, ISODate> {
  const out = new Map<string, ISODate>()
  if (!days.length) return out
  const n = settings.badges
  const by = new Map(days.map(d => [d.date, d]))
  const first = days[0].date

  let xp = 0, habits = 0
  for (const d of days) {
    xp += d.xp; habits += d.habitsDone
    if (!out.has('xp_first') && xp >= n.xp_first) out.set('xp_first', d.date)
    if (!out.has('habits_100') && habits >= n.habits_100) out.set('habits_100', d.date)
  }
  const run = (key: string, grace: number, hit: (d: DaySummary) => boolean) => {
    const reached: { n: number; date?: ISODate } = { n: n[key] }
    streakOf(first, today, grace, d => (by.has(d) && hit(by.get(d)!) ? 'hit' : 'miss'), reached)
    if (reached.date) out.set(key, reached.date)
  }
  const good = (d: DaySummary) => (d.overall.pct ?? 0) >= settings.streak_threshold
  run('first_week', 0, () => true)
  run('streak_7', settings.grace_days, good)
  run('streak_30', settings.grace_days, good)
  run('tracking_30', settings.grace_days, () => true)

  let best = 0
  for (const [i, s] of steps.entries()) {
    if (i >= n.steps_best && s.value > best) { out.set('steps_best', s.date); break }
    best = Math.max(best, s.value)
  }
  const weeks = new Map<string, number[]>()
  for (const d of days) if (d.overall.pct != null) weeks.set(mondayOf(d.date), [...(weeks.get(mondayOf(d.date)) ?? []), d.overall.pct])
  const full = [...weeks].filter(([, v]) => v.length === 7).sort(([a], [b]) => (a < b ? -1 : 1))
  let bestWeek = -1
  for (const [i, [w, v]] of full.entries()) {
    const avg = v.reduce((a, b) => a + b, 0) / 7
    if (i >= n.week_best && avg > bestWeek) { out.set('week_best', addDays(w, 6)); break }
    bestWeek = Math.max(bestWeek, avg)
  }
  if (workouts.length >= n.workouts_25) out.set('workouts_25', workouts[n.workouts_25 - 1])
  return out
}

/** Calendar colour bands. */
export function band(s: DaySummary | undefined): 'none' | 'low' | 'mid' | 'good' | 'great' {
  if (!s?.tracked || s.overall.pct == null) return 'none'
  const p = s.overall.pct
  return p >= 90 ? 'great' : p >= 70 ? 'good' : p >= 40 ? 'mid' : 'low'
}
