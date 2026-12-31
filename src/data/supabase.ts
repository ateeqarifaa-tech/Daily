import type { SupabaseClient, User } from '@supabase/supabase-js'
import { TABLES, type AnyRow, type Table } from '../lib/types'
import type { Change, Remote } from './sync'

export interface SupabaseConfig { url: string; key: string }
const SAVED = 'daily-supabase'

/** Keys that must never reach a browser: they bypass every access rule. */
export function isSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  try {
    return JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'
  } catch { return false }
}
export function checkConfig(c: SupabaseConfig): string | null {
  let u: URL
  try { u = new URL(c.url) } catch { return 'That project URL is not a web address. It looks like https://abcd1234.supabase.co' }
  if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') return 'The project URL must start with https://'
  if (!c.key) return 'Paste the publishable (anon) key as well.'
  if (isSecretKey(c.key)) return 'That is the secret key, which can read everyone’s data. Use the publishable (anon) key instead.'
  return null
}
export function readConfig(): SupabaseConfig | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (url && key) return { url, key }
  try {
    const c = JSON.parse(localStorage.getItem(SAVED) ?? 'null') as SupabaseConfig | null
    return c && !checkConfig(c) ? c : null
  } catch { return null }
}
export const configIsBuiltIn = () => !!import.meta.env.VITE_SUPABASE_URL && !!import.meta.env.VITE_SUPABASE_ANON_KEY
export function saveConfig(c: SupabaseConfig | null) {
  if (c) localStorage.setItem(SAVED, JSON.stringify(c))
  else localStorage.removeItem(SAVED)
}

let client: SupabaseClient | null = null
export async function connect(c: SupabaseConfig): Promise<SupabaseClient> {
  if (!client) {
    const { createClient } = await import('@supabase/supabase-js')
    client = createClient(c.url.replace(/\/+$/, ''), c.key, { auth: { storageKey: 'daily-auth' } })
  }
  return client
}

const PAGE = 1000
const CHUNK = 400
/** Look back a little on every fetch: rows saved at the same moment can become visible slightly out of order. */
const OVERLAP = 20_000

export function supabaseRemote(db: SupabaseClient, user: User): Remote {
  return {
    name: user.email ?? 'your account',
    async pull(cursor) {
      const since = (cursor ?? {}) as Partial<Record<Table, string>>
      const next = { ...since }
      const changes: Change[] = []
      for (const table of TABLES) {
        const from = since[table] ? new Date(Date.parse(since[table]!) - OVERLAP).toISOString() : '1970-01-01T00:00:00Z'
        for (let at = 0; ; at += PAGE) {
          const { data, error } = await db.from(table).select('*').gt('synced_at', from)
            .order('synced_at').order('id').range(at, at + PAGE - 1)
          if (error) throw error
          for (const { user_id: _u, synced_at, ...row } of data) {
            changes.push({ table, row: row as unknown as AnyRow })
            if (!next[table] || synced_at > next[table]!) next[table] = synced_at
          }
          if (data.length < PAGE) break
        }
      }
      return { changes, cursor: next }
    },
    async push(changes) {
      for (const table of TABLES) {
        const rows = changes.filter(c => c.table === table).map(c => ({ ...c.row, user_id: user.id }))
        for (let i = 0; i < rows.length; i += CHUNK) {
          const { error } = await db.from(table).upsert(rows.slice(i, i + CHUNK), { onConflict: 'user_id,id' })
          if (error) throw error
        }
      }
    },
    async erase() {
      const { error } = await db.rpc('delete_my_account')
      if (error) throw error
    },
  }
}
