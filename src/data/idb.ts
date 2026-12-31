/**
 * On-device storage (IndexedDB), with a small synchronous journal in localStorage. The journal covers the
 * few milliseconds between a tap and IndexedDB finishing, so a refresh mid-save cannot lose the tap.
 */
import type { AnyRow, Table } from '../lib/types'

export interface Stored { k: string; table: Table; row: AnyRow; dirty: 0 | 1 }

const WAL = 'daily-wal:'
const tab = Math.random().toString(36).slice(2)

const wait = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const finished = (t: IDBTransaction) => new Promise<void>((ok, no) => {
  t.oncomplete = () => ok()
  t.onerror = t.onabort = () => no(t.error ?? new Error('Storage was interrupted'))
})

export class Disk {
  private pending = new Map<string, Stored>()
  private constructor(readonly scope: string, private db: IDBDatabase | null) {}

  static async open(scope: string): Promise<Disk> {
    try {
      const req = indexedDB.open(`daily-${scope}`, 1)
      req.onupgradeneeded = () => {
        req.result.createObjectStore('rows', { keyPath: 'k' })
        req.result.createObjectStore('meta')
      }
      const db = await wait(req)
      db.onversionchange = () => db.close()
      return new Disk(scope, db)
    } catch {
      return new Disk(scope, null)
    }
  }
  /** False when the browser refuses storage (some private windows): the app still runs, but says so. */
  get durable() { return this.db !== null }
  private walKey(id = tab) { return `${WAL}${this.scope}:${id}` }

  async load(): Promise<Stored[]> {
    if (!this.db) return []
    const rows = new Map((await wait(this.db.transaction('rows').objectStore('rows').getAll() as IDBRequest<Stored[]>)).map(s => [s.k, s]))
    const replay: Stored[] = []
    const keys: string[] = []
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)!
        if (!key.startsWith(this.walKey(''))) continue
        keys.push(key)
        for (const s of JSON.parse(localStorage.getItem(key) ?? '[]') as Stored[]) {
          const had = rows.get(s.k)
          if (!had || s.row.updated_at > had.row.updated_at) { rows.set(s.k, s); replay.push(s) }
        }
      }
    } catch { /* the journal is a safety net; the database itself is intact */ }
    if (replay.length) await this.write(replay)
    try { for (const k of keys) if (k !== this.walKey()) localStorage.removeItem(k) } catch { /* ignore */ }
    return [...rows.values()]
  }

  async write(items: Stored[]): Promise<void> {
    if (!this.db || !items.length) return
    for (const s of items) this.pending.set(s.k, s)
    this.saveWal()
    const t = this.db.transaction('rows', 'readwrite')
    const store = t.objectStore('rows')
    for (const s of items) store.put(s)
    await finished(t)
    for (const s of items) if (this.pending.get(s.k) === s) this.pending.delete(s.k)
    this.saveWal()
  }
  private saveWal() {
    try {
      if (this.pending.size) localStorage.setItem(this.walKey(), JSON.stringify([...this.pending.values()]))
      else localStorage.removeItem(this.walKey())
    } catch { /* storage full or blocked: IndexedDB is still being written */ }
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return this.db ? wait(this.db.transaction('meta').objectStore('meta').get(key) as IDBRequest<T>) : undefined
  }
  async setMeta(key: string, value: unknown): Promise<void> {
    if (!this.db) return
    const t = this.db.transaction('meta', 'readwrite')
    t.objectStore('meta').put(value, key)
    await finished(t)
  }
  async clear(): Promise<void> {
    this.pending.clear()
    this.saveWal()
    if (!this.db) return
    const t = this.db.transaction(['rows', 'meta'], 'readwrite')
    t.objectStore('rows').clear()
    t.objectStore('meta').clear()
    await finished(t)
  }
  close() { this.db?.close() }
}
