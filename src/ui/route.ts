import { useSyncExternalStore } from 'react'
import { isISODate } from '../lib/dates'

/** Screens live in the address hash, so Back works and no server rules are needed. */
export type Route = { page: 'today' | 'progress' | 'history' | 'preferences' } | { page: 'day'; date: string }
export function readRoute(hash: string): Route {
  const h = hash.replace(/^#/, '')
  if (h === 'progress' || h === 'history' || h === 'preferences') return { page: h }
  if (h.startsWith('day-') && isISODate(h.slice(4))) return { page: 'day', date: h.slice(4) }
  return { page: 'today' }
}
export function go(to: string) { location.hash = to; window.scrollTo(0, 0) }
export const useRoute = () => readRoute(useSyncExternalStore(
  fn => { window.addEventListener('hashchange', fn); return () => window.removeEventListener('hashchange', fn) }, () => location.hash))
