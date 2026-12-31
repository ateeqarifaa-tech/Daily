/** Everything the user can do. Each action saves, corrects the XP ledger and updates badges in one step. */
import { todayIn, type ISODate } from '../lib/dates'
import { DEFAULT_SETTINGS, TOP_THREE } from '../lib/defaults'
import { badgesEarned, buildPlan, earnedXp, hasEntry, medalFor } from '../lib/engine'
import type { EntryExtras, Habit, HabitEntry, PlanItem, PrayerKey, SettingsData } from '../lib/types'
import { store } from './store'

export const today = (): ISODate => todayIn(store.settings.timezone)

export type Celebration = { type: 'medal'; level: number } | { type: 'badge'; key: string }
let celebrate: (c: Celebration) => void = () => {}
export const onCelebrate = (fn: typeof celebrate) => { celebrate = fn }

/* ----------------------------------------------------------------- days */

function recordedIds(date: ISODate) {
  return new Set([...store.day(date).entries.values()].filter(hasEntry).map(e => e.habit_id))
}
/** The checklist for a day: the saved one if it exists, otherwise what it would be. */
export function planFor(date: ISODate): PlanItem[] {
  const saved = store.get('daily_records', date)
  return saved?.plan ?? buildPlan(store.all('habits', true), date, recordedIds(date))
}
/** Create a day's record if there is none. Past days are frozen; today and days ahead follow changes to your habits. */
export function ensureDay(date: ISODate) {
  const saved = store.get('daily_records', date)
  if (saved && date < today()) return
  const plan = buildPlan(store.all('habits', true), date, recordedIds(date), saved?.plan)
  store.put('daily_records', { id: date, date, plan })
}
/** Rebuild a past day's checklist from current habits, keeping everything recorded on it. */
export function refreshPlan(date: ISODate) {
  act(date, () => store.put('daily_records', {
    id: date, date, plan: buildPlan(store.all('habits', true), date, recordedIds(date), store.get('daily_records', date)?.plan),
  }))
}

/* ------------------------------------------------------------------- XP */

/** Correct a day's XP to match what is recorded. Nothing is earned before the day arrives. */
export function reconcileXp(date: ISODate) {
  if (date > today()) return
  const day = store.day(date)
  const want = earnedXp(day)
  for (const x of day.xp) if (!want.has(x.source)) store.put('xp_transactions', { ...x, amount: 0 })
  for (const [source, amount] of want) store.put('xp_transactions', { id: `${date}:${source}`, date, source, amount })
}
export function reconcileBadges(announce: boolean) {
  const days = store.trackedDays()
  const steps = days.flatMap(d => {
    const v = store.day(d.date).entries.get('h_steps')?.value
    return v == null ? [] : [{ date: d.date, value: v }]
  })
  const workouts = days.filter(d => store.day(d.date).entries.get('h_workout')?.done).map(d => d.date)
  const want = badgesEarned({ days, today: today(), settings: store.settings, steps, workouts })
  for (const row of store.all('earned_achievements')) if (!want.has(row.id)) store.remove('earned_achievements', row.id)
  for (const [id, earned_on] of want) {
    if (announce && !store.get('earned_achievements', id)) celebrate({ type: 'badge', key: id })
    store.put('earned_achievements', { id, earned_on })
  }
}

/** Bring the checklists of today and any days filled in ahead up to date with the current habits. */
function refreshAhead() {
  const now = today()
  ensureDay(now)
  for (const r of store.all('daily_records')) if (r.date > now) ensureDay(r.date)
}
/** Give days that were filled in ahead their XP once they arrive, even if the app wasn't opened on the day. */
function creditArrivals() {
  const now = today()
  for (const r of store.all('daily_records')) {
    if (r.date > now) continue
    const day = store.day(r.date)
    if (!day.xp.length && earnedXp(day).size) reconcileXp(r.date)
  }
}
let opened = ''
/** Start the current day. Cheap to call often: the full pass runs once per day. */
export function openDay() {
  const key = `${store.scope}:${today()}`
  store.batch(() => {
    ensureDay(today())
    if (key === opened) return
    opened = key
    reconcileXp(today())
    creditArrivals()
    reconcileBadges(false)
  })
}

function act(date: ISODate, fn: () => void) {
  const medals = store.settings.medals
  const before = medalFor(store.lifetimeXp(), medals).level
  store.batch(() => {
    ensureDay(date)
    fn()
    reconcileXp(date)
    reconcileBadges(true)
  })
  const after = medalFor(store.lifetimeXp(), medals).level
  if (after > before) celebrate({ type: 'medal', level: after })
}

/** After a sync: correct XP on the days that changed, and bring today's checklist up to date. */
export function settle(dates: Iterable<ISODate>) {
  store.batch(() => {
    refreshAhead()
    for (const d of new Set([...dates, today()])) reconcileXp(d)
    creditArrivals()
    reconcileBadges(false)
  })
}

/* --------------------------------------------------------------- entries */

export type EntryPatch = { done?: boolean; value?: number | null; extras?: EntryExtras }
export function setEntry(date: ISODate, habit_id: string, patch: EntryPatch) {
  act(date, () => {
    const had = store.get('habit_entries', `${date}:${habit_id}`) as HabitEntry | undefined
    store.put('habit_entries', {
      id: `${date}:${habit_id}`, date, habit_id,
      done: patch.done ?? had?.done ?? false,
      value: patch.value !== undefined ? patch.value : had?.value ?? null,
      extras: { ...had?.extras, ...patch.extras },
    })
  })
}
export function setPrayer(date: ISODate, prayer: PrayerKey, done: boolean) {
  act(date, () => store.put('prayer_records', { id: `${date}:${prayer}`, date, prayer, done }))
}
export function setPriority(date: ISODate, position: number, patch: { title?: string; notes?: string; done?: boolean }) {
  act(date, () => {
    const id = `${date}:${position}`
    const had = store.get('priorities', id)
    const next = { id, date, position, title: had?.title ?? '', notes: had?.notes ?? '', done: had?.done ?? false, ...patch }
    if (!next.title.trim()) next.done = false
    store.put('priorities', next)
  })
}
/** Remove an additional task (fourth onwards). */
export function removePriority(date: ISODate, position: number) {
  if (position >= TOP_THREE) act(date, () => store.remove('priorities', `${date}:${position}`))
}
export function setJournal(date: ISODate, patch: Partial<Record<'went_well' | 'improve' | 'achievement' | 'notes', string>>) {
  act(date, () => {
    const had = store.get('journal_entries', date)
    store.put('journal_entries', { went_well: '', improve: '', achievement: '', notes: '', ...had, ...patch, id: date, date })
  })
}
/** Clear one day completely. */
export function deleteDay(date: ISODate) {
  store.batch(() => {
    const d = store.day(date)
    for (const e of [...d.entries.values()]) store.remove('habit_entries', e.id)
    for (const p of [...d.prayers.keys()]) store.remove('prayer_records', `${date}:${p}`)
    for (const p of d.priorities) store.remove('priorities', p.id)
    for (const x of d.xp) store.put('xp_transactions', { ...x, amount: 0 })
    store.remove('journal_entries', date)
    store.remove('daily_records', date)
    if (date === today()) ensureDay(date)
    reconcileBadges(false)
  })
}

/* ---------------------------------------------------- habits and settings */

/** Changes to habits and settings apply from today onwards. Earlier days keep the checklist they had. */
function andToday(fn: () => void) {
  store.batch(() => {
    fn()
    refreshAhead()
    reconcileXp(today())
    reconcileBadges(false)
  })
}
export const saveHabit = (h: Omit<Habit, 'updated_at' | 'deleted'>) =>
  andToday(() => store.put('habits', h.category === 'spiritual' ? { ...h, xp: 0 } : h))
export const deleteHabit = (id: string) => andToday(() => store.remove('habits', id))
export function newHabitId() {
  return 'c_' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`)
}
/** Move a habit one place up or down within its category. */
export function moveHabit(id: string, dir: -1 | 1) {
  const me = store.get('habits', id)
  if (!me) return
  const list = store.all('habits').filter(h => h.category === me.category).sort((a, b) => a.sort - b.sort)
  const at = list.findIndex(h => h.id === id)
  if (!list[at + dir]) return
  const slots = list.map(h => h.sort)
  if (new Set(slots).size !== slots.length) slots.forEach((_, i) => (slots[i] = slots[0] + i))
  ;[list[at], list[at + dir]] = [list[at + dir], list[at]]
  andToday(() => list.forEach((h, i) => store.put('habits', { ...h, sort: slots[i] })))
}
export function saveSettings(patch: Partial<SettingsData>) {
  andToday(() => store.put('user_settings', { id: 'settings', data: { ...store.settings, ...patch } }))
}
export const resetSettings = (keys: (keyof SettingsData)[]) =>
  saveSettings(Object.fromEntries(keys.map(k => [k, DEFAULT_SETTINGS[k]])) as Partial<SettingsData>)
