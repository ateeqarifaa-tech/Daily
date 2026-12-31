/**
 * Keeps the device and the cloud the same: fetch what changed, merge it (newest change to each row wins),
 * then send what is still newer here. Safe to interrupt and repeat at any point.
 */
import type { AnyRow, Table } from '../lib/types'
import { settle } from './actions'
import { store } from './store'

export type Change = { table: Table; row: AnyRow }
export interface Remote {
  name: string
  /** Everything changed since `cursor`, and the cursor to use next time. */
  pull(cursor: unknown): Promise<{ changes: Change[]; cursor: unknown }>
  push(changes: Change[]): Promise<void>
  /** Permanently remove everything held for this person, including the account where there is one. */
  erase(): Promise<void>
}
export type SyncState = 'off' | 'syncing' | 'synced' | 'waiting' | 'offline' | 'error'

class Sync {
  state: SyncState = 'off'
  error = ''
  lastAt: number | null = null
  private remote: Remote | null = null
  private running: Promise<void> | null = null
  private again = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private fails = 0
  private listeners = new Set<() => void>()
  private snapshot = 0

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => void this.listeners.delete(fn) }
  getSnapshot = () => this.snapshot
  get on() { return this.remote !== null }
  get via() { return this.remote?.name ?? '' }
  private set(state: SyncState, error = '') {
    this.state = state; this.error = error; this.snapshot++
    for (const f of this.listeners) f()
  }

  async start(remote: Remote) {
    this.stop()
    this.remote = remote
    store.onLocalChange = () => {
      if (this.state === 'synced') this.set('waiting')
      this.soon(1200)
    }
    await this.now()
  }
  stop() {
    clearTimeout(this.timer)
    this.remote = null
    store.onLocalChange = () => {}
    this.set('off')
  }
  soon(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.now(), ms)
  }
  /** Run now. If a sync is already going, run once more after it. */
  now(): Promise<void> {
    if (!this.remote) return Promise.resolve()
    if (this.running) { this.again = true; return this.running }
    this.running = this.run().finally(() => {
      this.running = null
      if (this.again) { this.again = false; this.soon(50) }
    })
    return this.running
  }
  private async run() {
    const remote = this.remote!
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return this.set('offline')
    if (this.state !== 'synced') this.set('syncing')
    try {
      const { changes, cursor } = await remote.pull(await store.getMeta('cursor'))
      if (this.remote !== remote) return
      settle(store.merge(changes))
      await store.setMeta('cursor', cursor)
      const out = store.pendingRows()
      if (out.length) {
        this.set('syncing')
        await remote.push(out)
        if (this.remote !== remote) return
        store.markSent(out)
      }
      this.fails = 0
      this.lastAt = Date.now()
      this.set(store.pendingCount ? 'waiting' : 'synced')
      if (store.pendingCount) this.soon(800)
    } catch (e) {
      if (this.remote !== remote) return
      this.fails++
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false
      const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e)
      const network = offline || /fetch|network|load failed|timed? ?out/i.test(msg)
      this.set(network ? 'offline' : 'error', network ? '' : msg)
      this.soon(Math.min(60_000, 2_000 * 2 ** this.fails))
    }
  }
  async erase() { await this.remote?.erase() }
  /** Is everything on this device also in the cloud? */
  get safe() { return this.on && store.pendingCount === 0 }
}
export const sync = new Sync()

export function watchConnection() {
  const go = () => void sync.now()
  window.addEventListener('online', go)
  window.addEventListener('offline', go)
  window.addEventListener('focus', go)
  document.addEventListener('visibilitychange', go)
  setInterval(() => { if (document.visibilityState === 'visible') go() }, 30_000)
}
