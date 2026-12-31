/**
 * The app's working copy: every row in memory, written straight through to the device, and marked
 * "dirty" until the cloud has it. Screens read from here and re-render when `version` changes.
 */
import { todayIn, type ISODate } from '../lib/dates'
import { DEFAULT_SETTINGS, defaultHabits } from '../lib/defaults'
import { summarise, type DayData, type DaySummary } from '../lib/engine'
import {
  TABLES, type AnyRow, type Habit, type HabitEntry, type JournalEntry, type PrayerKey, type Priority,
  type RowOf, type SettingsData, type SettingsRow, type Table, type XpTransaction,
} from '../lib/types'
import { Disk, type Stored } from './idb'

interface Bucket {
  habit_entries: Map<string, HabitEntry>
  prayer_records: Map<PrayerKey, boolean>
  priorities: Map<string, Priority>
  xp_transactions: Map<string, XpTransaction>
}
const keyOf = (t: Table, id: string) => `${t}/${id}`
type Listener = () => void

export class Store {
  private rows = Object.fromEntries(TABLES.map(t => [t, new Map()])) as unknown as { [T in Table]: Map<string, RowOf[T]> }
  private dirty = new Set<string>()
  private buckets = new Map<ISODate, Bucket>()
  private summaries = new Map<ISODate, DaySummary>()
  private listeners = new Set<Listener>()
  private depth = 0
  private queue: Stored[] = []
  private clock = 0
  private disk!: Disk
  private channel: BroadcastChannel | null = null
  private settingsCache: SettingsData | null = null
  version = 0
  saveError = false
  /** Called after a local change, so the sync loop can send it. */
  onLocalChange: () => void = () => {}

  async open(scope: string) {
    this.channel?.close()
    this.channel = null
    this.disk?.close()
    this.reset()
    this.disk = await Disk.open(scope)
    for (const s of await this.disk.load()) this.place(s.table, s.row, s.dirty === 1)
    this.seed()
    try { this.channel = new BroadcastChannel(`daily-${scope}`) } catch { /* other tabs catch up through sync instead */ }
    if (this.channel) {
      this.channel.onmessage = e => {
        for (const s of e.data as Stored[]) this.place(s.table, s.row, s.dirty === 1)
        this.changed()
      }
    }
    this.changed()
  }
  get scope() { return this.disk.scope }
  get durable() { return this.disk.durable }

  private reset() {
    for (const t of TABLES) this.rows[t].clear()
    this.dirty.clear(); this.buckets.clear(); this.summaries.clear()
    this.settingsCache = null; this.queue = []; this.saveError = false
  }
  /** Starting habits and settings carry timestamp 1, so any customised copy always wins over them. */
  private seed() {
    this.batch(() => {
      if (!this.rows.user_settings.size) this.write('user_settings', { id: 'settings', updated_at: 1, deleted: false, data: DEFAULT_SETTINGS })
      if (!this.rows.habits.size) for (const h of defaultHabits()) this.write('habits', h)
    })
  }

  /* ------------------------------------------------------------ reading */
  subscribe = (fn: Listener) => { this.listeners.add(fn); return () => void this.listeners.delete(fn) }
  getVersion = () => this.version
  get<T extends Table>(table: T, id: string): RowOf[T] | undefined {
    const r = this.rows[table].get(id)
    return r && !r.deleted ? r : undefined
  }
  all<T extends Table>(table: T, withDeleted = false): RowOf[T][] {
    const v = [...this.rows[table].values()] as RowOf[T][]
    return withDeleted ? v : v.filter(r => !r.deleted)
  }
  /** Settings merged over the defaults, so older saves gain new options automatically. */
  get settings(): SettingsData {
    if (!this.settingsCache) {
      const d = (this.rows.user_settings.get('settings') as SettingsRow | undefined)?.data ?? DEFAULT_SETTINGS
      this.settingsCache = { ...DEFAULT_SETTINGS, ...d, badges: { ...DEFAULT_SETTINGS.badges, ...d.badges } }
    }
    return this.settingsCache
  }
  /** A habit's name even after deletion. */
  habitName(id: string): string {
    return (this.rows.habits.get(id) as Habit | undefined)?.name ?? 'Removed habit'
  }
  day(date: ISODate): DayData {
    const b = this.buckets.get(date)
    return {
      date,
      plan: this.get('daily_records', date)?.plan ?? null,
      entries: b?.habit_entries ?? new Map(),
      prayers: b?.prayer_records ?? new Map(),
      priorities: b ? [...b.priorities.values()].sort((x, y) => x.position - y.position) : [],
      journal: (this.get('journal_entries', date) as JournalEntry | undefined) ?? null,
      xp: b ? [...b.xp_transactions.values()] : [],
    }
  }
  summary(date: ISODate): DaySummary {
    let s = this.summaries.get(date)
    if (!s) this.summaries.set(date, (s = summarise(this.day(date), this.settings)))
    return s
  }
  /** Every day up to today with something recorded, oldest first. Days filled in ahead of time join on the day itself. */
  trackedDays(): DaySummary[] {
    const today = todayIn(this.settings.timezone)
    return this.recordedDays().filter(s => s.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1))
  }
  /** Every day with something recorded, including days still to come. */
  recordedDays(): DaySummary[] {
    return this.all('daily_records').map(r => this.summary(r.date)).filter(s => s.tracked)
  }
  lifetimeXp(): number {
    let n = 0
    for (const x of this.rows.xp_transactions.values()) if (!x.deleted) n += x.amount
    return n
  }

  /* ------------------------------------------------------------ writing */
  private depthDone() {
    if (--this.depth || !this.queue.length) return
    const items = this.queue
    this.queue = []
    this.changed()
    this.channel?.postMessage(items)
    this.disk.write(items).then(
      () => { if (this.saveError) { this.saveError = false; this.changed() } },
      () => { this.saveError = true; this.changed() },
    )
  }
  /** Group changes so they are saved together or not at all, with one re-render. */
  batch<T>(fn: () => T): T {
    this.depth++
    try { return fn() } finally { this.depthDone() }
  }
  private write<T extends Table>(table: T, row: RowOf[T], dirty = true) {
    this.place(table, row, dirty)
    this.queue.push({ k: keyOf(table, row.id), table, row, dirty: dirty ? 1 : 0 })
  }
  /** Save a change made by the user. Does nothing if nothing differs. */
  put<T extends Table>(table: T, row: Omit<RowOf[T], 'updated_at' | 'deleted'> & { deleted?: boolean }) {
    const had = this.rows[table].get(row.id)
    const next = { ...had, ...row, deleted: row.deleted ?? false } as RowOf[T]
    if (had && JSON.stringify({ ...had, updated_at: 0 }) === JSON.stringify({ ...next, updated_at: 0 })) return
    this.clock = Math.max(Date.now(), this.clock + 1, (had?.updated_at ?? 0) + 1)
    next.updated_at = this.clock
    this.batch(() => this.write(table, next))
    this.onLocalChange()
  }
  remove<T extends Table>(table: T, id: string) {
    const had = this.rows[table].get(id)
    if (had && !had.deleted) this.put(table, { ...had, deleted: true })
  }

  /** Take in rows from the cloud. Returns the dates affected. The newest version of each row wins. */
  merge(rows: { table: Table; row: AnyRow }[]): Set<ISODate> {
    const dates = new Set<ISODate>()
    this.batch(() => {
      for (const { table, row } of rows) {
        const had = this.rows[table].get(row.id)
        if (had && had.updated_at > row.updated_at) continue
        if (had && had.updated_at === row.updated_at && !this.dirty.has(keyOf(table, row.id))) continue
        this.write(table, row as RowOf[typeof table], false)
        if ('date' in row) dates.add(row.date)
      }
    })
    return dates
  }
  pendingRows(): { table: Table; row: AnyRow }[] {
    const out: { table: Table; row: AnyRow }[] = []
    for (const t of TABLES) for (const row of this.rows[t].values()) if (this.dirty.has(keyOf(t, row.id))) out.push({ table: t, row })
    return out
  }
  get pendingCount() { return this.dirty.size }
  /** Mark rows as safely in the cloud, unless they changed again while being sent. */
  markSent(sent: { table: Table; row: AnyRow }[]) {
    this.batch(() => {
      for (const { table, row } of sent) if (this.rows[table].get(row.id) === row) this.write(table, row as RowOf[typeof table], false)
    })
  }
  markAllDirty() {
    this.batch(() => { for (const t of TABLES) for (const row of this.rows[t].values()) this.write(t, row as RowOf[typeof t]) })
  }

  getMeta = <T,>(k: string) => this.disk.getMeta<T>(k)
  setMeta = (k: string, v: unknown) => this.disk.setMeta(k, v)
  async wipe() {
    await this.disk.clear()
    this.reset()
    this.seed()
    this.changed()
  }

  private place(table: Table, row: AnyRow, dirty: boolean) {
    const k = keyOf(table, row.id)
    ;(this.rows[table] as Map<string, AnyRow>).set(row.id, row)
    if (dirty) this.dirty.add(k)
    else this.dirty.delete(k)
    this.clock = Math.max(this.clock, row.updated_at)
    if (table === 'user_settings') { this.settingsCache = null; this.summaries.clear() }
    if (!('date' in row)) return
    this.summaries.delete(row.date)
    let b = this.buckets.get(row.date)
    if (!b) this.buckets.set(row.date, (b = { habit_entries: new Map(), prayer_records: new Map(), priorities: new Map(), xp_transactions: new Map() }))
    const live = !row.deleted
    if (table === 'habit_entries') { const r = row as HabitEntry; if (live) b.habit_entries.set(r.habit_id, r); else b.habit_entries.delete(r.habit_id) }
    if (table === 'prayer_records') { const r = row as RowOf['prayer_records']; if (live) b.prayer_records.set(r.prayer, r.done); else b.prayer_records.delete(r.prayer) }
    if (table === 'priorities') { const r = row as Priority; if (live) b.priorities.set(r.id, r); else b.priorities.delete(r.id) }
    if (table === 'xp_transactions') { const r = row as XpTransaction; if (live) b.xp_transactions.set(r.id, r); else b.xp_transactions.delete(r.id) }
  }
  private changed() {
    this.version++
    for (const fn of this.listeners) fn()
  }
}
export const store = new Store()
