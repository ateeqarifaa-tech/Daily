import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { openDay, today } from '../data/actions'
import { checkReminders } from '../data/reminders'
import { session } from '../data/session'
import { store } from '../data/store'
import { sync } from '../data/sync'

/** Re-render whenever any record changes. The number is a handy memo key. */
export const useStore = () => useSyncExternalStore(store.subscribe, store.getVersion)
export const useSync = () => { useSyncExternalStore(sync.subscribe, sync.getSnapshot); return sync }
export const useSession = () => { useSyncExternalStore(session.subscribe, session.getSnapshot); return session }

/** Today's date, moving on by itself at midnight in the chosen time zone and whenever the app is reopened. */
export function useToday() {
  const [date, set] = useState(today)
  useEffect(() => {
    const tick = () => {
      const d = today()
      set(old => (old === d ? old : d))
      openDay()
      checkReminders()
    }
    const t = setInterval(tick, 15_000)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('focus', tick)
    const off = store.subscribe(() => set(today()))
    tick()
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); window.removeEventListener('focus', tick); off() }
  }, [])
  return date
}

/**
 * A text box that saves itself: shortly after typing stops, when the box is left, and when the app is
 * hidden, refreshed or closed. `save` returns an error message to refuse a value.
 */
export function useDraft(value: string, save: (v: string) => string | null | void, delay = 600) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState('')
  const live = useRef({ draft, save })
  live.current.save = save
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const flush = useCallback((final: boolean) => {
    clearTimeout(timer.current)
    const v = live.current.draft
    if (v === null) return
    const problem = live.current.save(v) || ''
    setError(problem)
    if (final && !problem) { live.current.draft = null; setDraft(null) }
  }, [])
  useEffect(() => {
    const hide = () => flush(false)
    window.addEventListener('pagehide', hide)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('pagehide', hide)
      document.removeEventListener('visibilitychange', hide)
      const v = live.current.draft
      clearTimeout(timer.current)
      if (v !== null) live.current.save(v)
    }
  }, [flush])
  return {
    text: draft ?? value, editing: draft !== null, error,
    change: (v: string) => { live.current.draft = v; setDraft(v); setError(''); clearTimeout(timer.current); timer.current = setTimeout(() => flush(false), delay) },
    done: () => flush(true),
  }
}

const PREFIX = 'daily-ui:'
/** Small per-device conveniences, such as which sections are folded. */
export function useRemembered<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => {
    try { const s = localStorage.getItem(PREFIX + key); return s ? (JSON.parse(s) as T) : initial } catch { return initial }
  })
  return [v, n => { set(n); try { localStorage.setItem(PREFIX + key, JSON.stringify(n)) } catch { /* fine */ } }]
}
