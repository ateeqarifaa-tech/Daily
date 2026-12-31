import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDay, deleteHabit, ensureDay, planFor, refreshPlan, saveHabit, saveSettings, setEntry, setJournal, setPrayer, setPriority, settle, today } from '../../src/data/actions'
import { Store, store } from '../../src/data/store'
import { exportCsv, exportJson, readBackup, restore } from '../../src/data/transfer'
import { blankHabit } from '../../src/lib/defaults'
import { sync, type Change, type Remote } from '../../src/data/sync'
import { checkConfig, isSecretKey } from '../../src/data/supabase'
import { parseNumber } from '../../src/ui/kit'

let n = 0
const flush = () => new Promise(r => setTimeout(r, 20))
const clock = (iso: string) => vi.setSystemTime(new Date(iso))
const Y = '2026-12-30', T = '2026-12-31'
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  clock('2026-12-31T10:00:00Z')
  sync.stop()
  localStorage.clear()
  await store.open('t' + ++n)
  ensureDay(today())
})
const reopen = async () => { await flush(); const s = new Store(); await s.open('t' + n); return s }
const habit = (id: string) => { const { updated_at: _u, deleted: _d, ...r } = store.get('habits', id)!; return r }

describe('saving', () => {
  it('scenarios 1 and 2: ticks and numbers survive closing and reopening', async () => {
    setEntry(T, 'h_bed', { done: true })
    setEntry(T, 'h_calories', { value: 2210 })
    const s = await reopen()
    expect(s.day(T).entries.get('h_bed')?.done).toBe(true)
    expect(s.day(T).entries.get('h_calories')?.value).toBe(2210)
    expect(s.lifetimeXp()).toBe(5)
  })
  it('scenario 11: a refresh in the middle of a save loses nothing and duplicates nothing', async () => {
    setEntry(T, 'h_bed', { done: true })
    // Opened before the first save has had a chance to finish.
    const s = new Store()
    await s.open('t' + n)
    expect(s.day(T).entries.get('h_bed')?.done).toBe(true)
    expect(s.all('habit_entries')).toHaveLength(1)
    expect(s.all('daily_records')).toHaveLength(1)
  })
  it('scenario 4: editing yesterday leaves today alone', () => {
    setEntry(T, 'h_steps', { value: 11000 })
    setEntry(Y, 'h_steps', { value: 4000 })
    expect(store.day(T).entries.get('h_steps')?.value).toBe(11000)
    expect(store.summary(T).xp).toBe(0 + store.day(T).xp.reduce((a, x) => a + x.amount, 0))
    expect(store.lifetimeXp()).toBe(20)
  })
})

describe('XP ledger', () => {
  it('scenario 5: tick, untick, retick, any number of times, is one line', () => {
    for (let i = 0; i < 7; i++) setEntry(T, 'h_room', { done: i % 2 === 0 })
    expect(store.lifetimeXp()).toBe(10)
    setEntry(T, 'h_room', { done: false })
    expect(store.lifetimeXp()).toBe(0)
    expect(store.all('xp_transactions')).toHaveLength(1)
    expect(store.all('xp_transactions')[0].amount).toBe(0)
  })
  it('correcting a number moves XP both ways, on past days too', () => {
    setEntry(Y, 'h_steps', { value: 10000 })
    expect(store.lifetimeXp()).toBe(20)
    setEntry(Y, 'h_steps', { value: 9999 })
    expect(store.lifetimeXp()).toBe(0)
    setEntry(Y, 'h_steps', { value: 12000 })
    expect(store.lifetimeXp()).toBe(20)
  })
  it('prayers never touch XP', () => {
    for (const p of ['fajr', 'zuhr', 'asr', 'maghrib', 'isha', 'tahajjud'] as const) setPrayer(T, p, true)
    setEntry(T, 'h_quran', { done: true })
    expect(store.all('xp_transactions')).toHaveLength(0)
    expect(store.summary(T).prayers.pct).toBe(100)
    expect(store.summary(T).overall.done).toBe(0)
  })
  it('new XP values apply from today; the past keeps what it earned', () => {
    setEntry(Y, 'h_bed', { done: true }); setEntry(T, 'h_bed', { done: true })
    saveHabit({ ...habit('h_bed'), xp: 50 })
    expect(store.summary(Y).xp).toBe(5)
    expect(store.summary(T).xp).toBe(50)
  })
})

describe('habits and targets over time', () => {
  it('scenario 6: a new step target leaves earlier days judged by the old one', () => {
    setEntry(Y, 'h_steps', { value: 10500 }); setEntry(T, 'h_steps', { value: 10500 })
    saveHabit({ ...habit('h_steps'), target: 12000 })
    expect(store.day(Y).entries.get('h_steps')?.value).toBe(10500)
    expect(store.summary(Y).lines.find(l => l.id === 'h_steps')?.done).toBe(true)
    expect(store.summary(T).lines.find(l => l.id === 'h_steps')?.done).toBe(false)
  })
  it('scenario 7: deleting a habit keeps every record of it, today’s included', () => {
    saveHabit(blankHabit('c_lang', { name: 'Learn Urdu', xp: 12 }))
    refreshPlan(Y)
    setEntry(Y, 'c_lang', { done: true }); setEntry(T, 'c_lang', { done: true })
    deleteHabit('c_lang')
    expect(planFor(Y).some(p => p.id === 'c_lang')).toBe(true)
    expect(planFor(T).some(p => p.id === 'c_lang')).toBe(true)
    expect(store.lifetimeXp()).toBe(24)
    clock('2027-01-01T09:00:00Z')
    ensureDay(today())
    expect(planFor('2027-01-01').some(p => p.id === 'c_lang')).toBe(false)
    expect(exportCsv()).toContain('Learn Urdu')
  })
  it('a rename shows from today and history keeps the old name', () => {
    setEntry(Y, 'h_bed', { done: true })
    saveHabit({ ...habit('h_bed'), name: 'Bed sorted' })
    expect(planFor(Y).find(p => p.id === 'h_bed')?.name).toBe('Bed made')
    expect(planFor(T).find(p => p.id === 'h_bed')?.name).toBe('Bed sorted')
  })
  it('scenario 9: after midnight there is one fresh, unticked record', () => {
    setEntry(T, 'h_bed', { done: true })
    setPriority(T, 0, { title: 'Submit logbook' })
    clock('2027-01-01T00:00:05Z')
    expect(today()).toBe('2027-01-01')
    ensureDay(today()); ensureDay(today())
    expect(store.all('daily_records').filter(r => r.date === '2027-01-01')).toHaveLength(1)
    expect(store.summary('2027-01-01')).toMatchObject({ tracked: false, overall: { done: 0 } })
    expect(store.day('2027-01-01').priorities).toHaveLength(0)
    expect(store.day(T).priorities[0].title).toBe('Submit logbook')
  })
  it('scenario 8: changing time zone moves no records', () => {
    setEntry(T, 'h_bed', { done: true }); setEntry(Y, 'h_room', { done: true })
    const before = JSON.stringify(store.all('habit_entries'))
    for (const timezone of ['Pacific/Kiritimati', 'Pacific/Honolulu', 'Europe/London']) saveSettings({ timezone })
    expect(JSON.stringify(store.all('habit_entries'))).toBe(before)
    expect(store.summary(Y).xp + store.summary(T).xp).toBe(15)
  })
  it('clearing a day removes that day only', () => {
    setEntry(Y, 'h_bed', { done: true }); setPrayer(Y, 'fajr', true); setJournal(Y, { notes: 'x' }); setEntry(T, 'h_room', { done: true })
    deleteDay(Y)
    expect(store.summary(Y).tracked).toBe(false)
    expect(store.lifetimeXp()).toBe(10)
  })
})

describe('scenario 12: typed numbers', () => {
  const p = (t: string, max = 200000, d = 0) => parseNumber(t, max, d)
  it('accepts sensible ones', () => {
    expect(p('7,450')).toEqual({ value: 7450 }); expect(p(' 7 450 ')).toEqual({ value: 7450 })
    expect(p('7.5', 24, 2)).toEqual({ value: 7.5 }); expect(p('7,5', 24, 2)).toEqual({ value: 7.5 })
    expect(p('')).toEqual({ value: null }); expect(p('0')).toEqual({ value: 0 })
  })
  it('explains the rest', () => {
    for (const t of ['abc', '-5', '999999999', '1e5', '7..5', '.', '12abc']) expect(p(t)).toHaveProperty('error')
    expect(p('25', 24, 2)).toEqual({ error: 'Use 24 or less' })
  })
})

describe('backups', () => {
  it('restore everything into an empty app', async () => {
    setEntry(T, 'h_steps', { value: 12345 }); setPrayer(Y, 'isha', true); setPriority(T, 0, { title: '=SUM(1)', done: true }); setJournal(Y, { went_well: 'Good, "really"' })
    saveHabit(blankHabit('c_x', { name: 'Outdoors' }))
    const json = exportJson(), xp = store.lifetimeXp(), csv = exportCsv()
    await store.open('t' + ++n)
    restore(readBackup(json))
    expect(store.lifetimeXp()).toBe(xp)
    expect(exportCsv()).toBe(csv)
    expect(csv).toContain('"Good, ""really"""')
  })
  it('refuse damaged files without changing anything', () => {
    setEntry(T, 'h_bed', { done: true })
    const good = JSON.parse(exportJson())
    const before = store.version
    const bad = (f: (j: typeof good) => void) => { const j = structuredClone(good); f(j); return () => readBackup(JSON.stringify(j)) }
    expect(() => readBackup('nope')).toThrow(/isn’t valid JSON/)
    expect(() => readBackup('{}')).toThrow(/isn’t a DAILY/)
    expect(bad(j => { j.version = 9 })).toThrow(/newer version/)
    expect(bad(j => { j.tables.habit_entries[0].value = 'lots' })).toThrow(/damaged/)
    expect(bad(j => { j.tables.habit_entries[0].date = '2026-02-31' })).toThrow(/damaged/)
    expect(bad(j => { j.tables.daily_records = [] })).toThrow(/day is missing/)
    expect(bad(j => { j.tables.habits = [] })).toThrow(/habit is missing/)
    expect(store.version).toBe(before)
  })
})

describe('sync', () => {
  /** A cloud that keeps the newest copy of each row, as the database does. */
  function cloud() {
    const rows = new Map<string, Change & { at: number }>()
    let at = 0, down = false
    const remote: Remote = {
      name: 'test',
      async pull(c) { if (down) throw new Error('Failed to fetch'); return { changes: [...rows.values()].filter(r => r.at > ((c as number) ?? 0)).map(({ table, row }) => ({ table, row })), cursor: at } },
      async push(cs) { if (down) throw new Error('Failed to fetch'); for (const c of cs) { const k = c.table + c.row.id, had = rows.get(k); if (!had || c.row.updated_at >= had.row.updated_at) rows.set(k, { ...structuredClone(c), at: ++at }) } },
      async erase() { rows.clear() },
    }
    return { remote, rows, set down(v: boolean) { down = v } }
  }
  it('scenario 3 and 10: two devices, one offline, end up identical with nothing counted twice', async () => {
    const c = cloud()
    const phone = 't' + n, pc = 'pc' + n
    setEntry(T, 'h_bed', { done: true }); setEntry(T, 'h_steps', { value: 9000 })
    await sync.start(c.remote); sync.stop(); await flush()
    clock('2026-12-31T11:00:00Z')
    await store.open(pc); ensureDay(T)
    setEntry(T, 'h_room', { done: true })
    await sync.start(c.remote)
    expect(store.lifetimeXp()).toBe(15)
    sync.stop(); await flush()
    clock('2026-12-31T12:00:00Z')
    await store.open(phone)
    c.down = true
    await sync.start(c.remote)
    expect(sync.state).toBe('offline')
    setEntry(T, 'h_steps', { value: 10400 })
    expect(store.lifetimeXp()).toBe(25)
    c.down = false
    await sync.now()
    expect(store.lifetimeXp()).toBe(35)
    expect(store.pendingCount).toBe(0)
    sync.stop(); await flush()
    await store.open(pc)
    await sync.start(c.remote)
    expect(store.lifetimeXp()).toBe(35)
    expect(store.day(T).entries.get('h_steps')?.value).toBe(10400)
    expect([...c.rows.values()].filter(r => r.table === 'daily_records')).toHaveLength(1)
  })
  it('a brand-new device never overwrites customised habits with the starting ones', async () => {
    const c = cloud()
    saveHabit({ ...habit('h_bed'), name: 'Mine' }); saveSettings({ display_name: 'A' })
    await sync.start(c.remote); sync.stop(); await flush()
    await store.open('fresh' + n); ensureDay(T)
    await sync.start(c.remote)
    expect(store.get('habits', 'h_bed')?.name).toBe('Mine')
    expect(store.settings.display_name).toBe('A')
    expect(planFor(T).find(p => p.id === 'h_bed')?.name).toBe('Mine')
  })
  it('one priority ticked on each device completes the set once', async () => {
    const c = cloud(), a = 't' + n
    ;[0, 1, 2].forEach(i => setPriority(T, i, { title: 'p' + i, done: i === 0 }))
    await sync.start(c.remote); sync.stop(); await flush()
    await store.open('b' + n); await sync.start(c.remote); setPriority(T, 1, { done: true }); await sync.now(); sync.stop(); await flush()
    await store.open(a); setPriority(T, 2, { done: true }); await sync.start(c.remote)
    expect(store.lifetimeXp()).toBe(15)
  })
  it('settling twice changes nothing', () => {
    setEntry(T, 'h_bed', { done: true })
    settle([T]); const rows = JSON.stringify(store.all('xp_transactions')); settle([T, Y])
    expect(JSON.stringify(store.all('xp_transactions'))).toBe(rows)
  })
})

describe('database settings', () => {
  const jwt = (role: string) => `x.${btoa(JSON.stringify({ role }))}.y`
  it('refuses secret keys', () => {
    expect(isSecretKey('sb_secret_abc')).toBe(true); expect(isSecretKey(jwt('service_role'))).toBe(true)
    expect(isSecretKey('sb_publishable_abc')).toBe(false); expect(isSecretKey(jwt('anon'))).toBe(false)
    expect(checkConfig({ url: 'https://a.supabase.co', key: jwt('service_role') })).toMatch(/secret key/)
    expect(checkConfig({ url: 'http://a.example', key: 'k' })).toMatch(/https/)
  })
})
