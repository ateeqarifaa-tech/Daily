import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDay, openDay, planFor, saveHabit, setEntry, setPrayer, setPriority } from '../../src/data/actions'
import { store } from '../../src/data/store'
import { sync } from '../../src/data/sync'
import { exportCsv, exportJson, readBackup } from '../../src/data/transfer'

const T = '2026-12-31', NEXT = '2027-01-01', LATER = '2027-01-04'
let n = 0
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-31T10:00:00Z'))
  sync.stop(); localStorage.clear()
  await store.open('ahead' + ++n)
  openDay()
})
const arrive = (iso: string) => { vi.setSystemTime(new Date(iso)); openDay() }
const rename = (id: string, name: string) => { const { updated_at: _u, deleted: _d, ...h } = store.get('habits', id)!; saveHabit({ ...h, name }) }

describe('days filled in ahead', () => {
  it('keep what was entered, but earn nothing and count nowhere until they arrive', () => {
    setEntry(NEXT, 'h_bed', { done: true }); setEntry(NEXT, 'h_steps', { value: 12000 })
    setPriority(NEXT, 0, { title: 'Call the bank' }); setPrayer(NEXT, 'fajr', true)
    expect(store.summary(NEXT).overall.done).toBe(2)
    expect(store.lifetimeXp()).toBe(0)
    expect(store.trackedDays()).toHaveLength(0)
    expect(store.all('earned_achievements')).toHaveLength(0)
    expect(exportCsv().split('\r\n')).toHaveLength(1)
    expect(readBackup(exportJson()).days).toBe(2)
  })
  it('earn their XP once, on the day', () => {
    setEntry(NEXT, 'h_bed', { done: true }); setEntry(NEXT, 'h_steps', { value: 12000 })
    arrive('2027-01-01T00:00:20Z')
    expect(store.lifetimeXp()).toBe(25)
    openDay(); openDay()
    expect(store.lifetimeXp()).toBe(25)
    expect(store.trackedDays().map(d => d.date)).toEqual([NEXT])
    setEntry(NEXT, 'h_bed', { done: false })
    expect(store.lifetimeXp()).toBe(20)
  })
  it('still earn it when the app was closed on the day', () => {
    setEntry(NEXT, 'h_bed', { done: true }); setEntry(LATER, 'h_room', { done: true })
    arrive('2027-01-03T09:00:00Z')
    expect(store.lifetimeXp()).toBe(5)
    arrive('2027-01-09T09:00:00Z')
    expect(store.lifetimeXp()).toBe(15)
  })
  it('follow habit changes until the day is over, then stay put', () => {
    setEntry(NEXT, 'h_bed', { done: true })
    rename('h_room', 'Bedroom tidy')
    expect(planFor(NEXT).find(p => p.id === 'h_room')?.name).toBe('Bedroom tidy')
    arrive('2027-01-02T09:00:00Z')
    rename('h_room', 'Room')
    expect(planFor(NEXT).find(p => p.id === 'h_room')?.name).toBe('Bedroom tidy')
  })
  it('can be cleared', () => {
    setEntry(NEXT, 'h_bed', { done: true }); setEntry(T, 'h_bed', { done: true })
    deleteDay(NEXT)
    arrive('2027-01-01T09:00:00Z')
    expect(store.lifetimeXp()).toBe(5)
    expect(store.summary(NEXT).tracked).toBe(false)
  })
})
