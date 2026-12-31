/**
 * Storage for the copy of DAILY. published as a private Claude artifact. Uses the page's own database, in
 * the viewer's private area. Rows are grouped into one document per week to stay well inside its limits.
 */
import { mondayOf } from '../lib/dates'
import type { AnyRow, Table } from '../lib/types'
import type { Change, Remote } from './sync'

interface Snap { id: string; exists: boolean; data(): Record<string, unknown> | undefined; metadata: { fromCache: boolean } }
interface DocRef { get(): Promise<Snap>; set(d: object): Promise<void>; update(d: object): Promise<void>; delete(): Promise<void> }
interface Query { get(): Promise<{ docs: Snap[]; metadata: { fromCache: boolean } }>; where(f: string, op: string, v: unknown): Query; onSnapshot(n: () => void, e?: (e: unknown) => void): () => void }
interface Collection extends Query { doc(id: string): DocRef }
interface ClaudeApi { use(name: string): Promise<unknown> }

const api = () => (globalThis as { claude?: ClaudeApi }).claude
export const inClaude = () => typeof api()?.use === 'function'
export async function claudeUse<T>(name: string): Promise<T | null> {
  try { return ((await api()?.use(name)) as T) ?? null } catch { return null }
}

const docFor = (c: Change) => ('date' in c.row ? `w-${mondayOf(c.row.date)}` : 'core')
const OVERLAP = 86_400_000

export async function claudeRemote(onRemoteChange: () => void): Promise<{ remote: Remote; id: string } | null> {
  const [db, user] = await Promise.all([
    claudeUse<{ collection(p: string): Collection }>('db'),
    claudeUse<{ id(): Promise<string | null> }>('user'),
  ])
  const id = await user?.id()
  if (!db || !id) return null
  const mine = db.collection(`data/users/${id}`)
  const remote: Remote = {
    name: 'your Claude account',
    async pull(cursor) {
      const since = typeof cursor === 'number' ? cursor : 0
      const res = await (since ? mine.where('u', '>', since - OVERLAP) : mine).get()
      if (res.metadata?.fromCache) throw new Error('network: storage did not answer')
      let next = since
      const changes: Change[] = []
      for (const d of res.docs) {
        const body = d.data() as { u: number; rows: Record<string, string> } | undefined
        if (!body?.rows) continue
        next = Math.max(next, body.u)
        for (const [k, json] of Object.entries(body.rows)) {
          const row = JSON.parse(json) as AnyRow
          changes.push({ table: k.slice(0, k.indexOf('/')) as Table, row })
        }
      }
      return { changes, cursor: next }
    },
    async push(changes) {
      const docs = new Map<string, Record<string, string>>()
      for (const c of changes) {
        const k = docFor(c)
        if (!docs.has(k)) docs.set(k, {})
        docs.get(k)![`${c.table}/${c.row.id}`] = JSON.stringify(c.row)
      }
      const u = Date.now()
      for (const [k, rows] of docs) {
        const ref = mine.doc(k)
        const had = await ref.get()
        if (had.exists) await ref.update({ u, rows })
        else if (had.metadata?.fromCache) throw new Error('network: storage did not answer')
        else await ref.set({ u, rows })
      }
    },
    async erase() {
      for (const d of (await mine.get()).docs) await mine.doc(d.id).delete()
    },
  }
  mine.where('u', '>', Date.now()).onSnapshot(onRemoteChange, () => {})
  return { remote, id }
}
