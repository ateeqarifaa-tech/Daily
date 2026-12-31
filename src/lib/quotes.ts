import { daysBetween, type ISODate } from './dates'
import type { Quote, QuoteKind } from './types'

export const QUOTE_KINDS: [QuoteKind, string][] = [
  ['quran', 'Quran'], ['hadith', 'Hadith'], ['sufi', 'Sufis and scholars'],
  ['stoic', 'Stoics'], ['wisdom', 'Philosophers and writers'], ['drive', 'Drive and success'],
]
export function quotePool(all: Quote[], off: QuoteKind[]): Quote[] {
  const some = all.filter(q => !off.includes(q.kind))
  return some.length ? some : all
}
/**
 * The quote for a date. It depends only on the date and the chosen kinds, so every device shows the same one,
 * and none comes round again until the whole pool has been seen.
 */
export function quoteFor(pool: Quote[], date: ISODate): Quote {
  const n = daysBetween('2026-12-31', date)
  return pool[((n % pool.length) + pool.length) % pool.length]
}
/** Any quote except the one showing. */
export function anotherQuote(pool: Quote[], now: string, random = Math.random): Quote {
  const rest = pool.filter(q => q.id !== now)
  return rest.length ? rest[Math.floor(random() * rest.length)] : pool[0]
}
