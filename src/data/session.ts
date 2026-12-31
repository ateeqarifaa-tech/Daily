/** Decides where data lives: this device only, a Supabase account, or the viewer's Claude account. */
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { openDay, settle } from './actions'
import { Disk } from './idb'
import { claudeRemote, inClaude } from './claude'
import { store } from './store'
import { connect, readConfig, supabaseRemote } from './supabase'
import { sync } from './sync'

export type Mode = 'loading' | 'signin' | 'ready' | 'newpassword'
class Session {
  mode: Mode = 'loading'
  user: User | null = null
  db: SupabaseClient | null = null
  private n = 0
  private listeners = new Set<() => void>()
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => void this.listeners.delete(fn) }
  getSnapshot = () => this.n
  private set(mode: Mode) { this.mode = mode; this.n++; for (const f of this.listeners) f() }

  async boot() {
    if (inClaude()) {
      await store.open('claude')
      openDay()
      this.set('ready')
      const c = await claudeRemote(() => sync.soon(400))
      if (c) await sync.start(c.remote)
      return
    }
    const config = readConfig()
    if (config) {
      try {
        this.db = await connect(config)
        this.db.auth.onAuthStateChange((event, s) => {
          if (event === 'PASSWORD_RECOVERY') setTimeout(() => this.set('newpassword'))
          if (event === 'SIGNED_OUT' && this.user) setTimeout(() => void this.leave())
          if (s) this.user = s.user
        })
        const { data } = await this.db.auth.getSession()
        if (this.mode === 'newpassword') return
        if (data.session) return await this.enter(data.session.user)
        if (!deviceOnly()) return this.set('signin')
      } catch { /* the library couldn't load: carry on with what is on this device */ }
    }
    await this.useDevice()
  }
  async useDevice() {
    await store.open('local')
    openDay()
    this.set('ready')
  }
  /** Open this person's data. Anything recorded on the device before signing in is carried into the account. */
  async enter(user: User) {
    this.user = user
    setDeviceOnly(false)
    await store.open('local')
    const carry = store.recordedDays().length || store.all('habits', true).some(h => h.updated_at > 1) ? store.pendingRows() : []
    await store.open(user.id)
    const first = !(await store.getMeta('cursor'))
    if (carry.length) {
      const dates = store.merge(carry)
      store.markAllDirty()
      settle(dates)
      await store.setMeta('carried', true)
    }
    openDay()
    this.set('ready')
    const started = sync.start(supabaseRemote(this.db!, user))
    if (first) await started
    if (carry.length) {
      await started
      if (sync.safe) await clearScope('local')
    }
  }
  async signOut() {
    await sync.now()
    const safe = sync.safe
    sync.stop()
    this.user = null
    if (safe) await store.wipe()
    await this.db?.auth.signOut({ scope: 'local' })
    this.set('signin')
  }
  private async leave() {
    sync.stop()
    this.user = null
    this.set('signin')
  }
  async deleteEverything() {
    if (sync.on) await sync.erase()
    sync.stop()
    await store.wipe()
    if (this.user) {
      this.user = null
      await this.db?.auth.signOut({ scope: 'local' }).catch(() => {})
      this.set('signin')
    } else location.reload()
  }
  done() { if (this.user) void this.enter(this.user); else this.set('signin') }
}
async function clearScope(scope: string) {
  const d = await Disk.open(scope)
  await d.clear()
  d.close()
}
const KEY = 'daily-device-only'
const deviceOnly = () => { try { return localStorage.getItem(KEY) === '1' } catch { return true } }
export const setDeviceOnly = (v: boolean) => { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY) } catch { /* ignore */ } }
export const session = new Session()
