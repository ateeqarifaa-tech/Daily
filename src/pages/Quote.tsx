import { Shuffle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { store } from '../data/store'
import type { ISODate } from '../lib/dates'
import { anotherQuote, quoteFor, quotePool } from '../lib/quotes'
import type { Quote } from '../lib/types'
import { useRemembered } from '../ui/hooks'

let bank: Quote[] | null = null
/** The bank is a separate file, so the rest of the page never waits for it. */
const load = () => import('../data/quotes.json').then(m => (bank = m.default as Quote[]))

/** Changes by itself each day. "Randomise" swaps it on this device until the next day. */
export function DailyQuote({ date }: { date: ISODate }) {
  const [all, setAll] = useState(bank)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useRemembered<{ date: ISODate; id: string } | null>('quote', null)
  useEffect(() => { if (!all) load().then(setAll, () => setFailed(true)) }, [all])
  if (failed) return null
  if (!all) return <section className="quote panel" aria-hidden />
  const pool = quotePool(all, store.settings.quotes_off)
  const own = quoteFor(pool, date)
  const q = (picked?.date === date && pool.find(x => x.id === picked.id)) || own
  return (
    <section className="quote panel" aria-label="Quote of the day">
      <figure>
        <div aria-live="polite" key={q.id}>
          <blockquote>{q.text}</blockquote>
          {q.plain && <p>{q.plain}</p>}
        </div>
        <div className="quotefoot">
          <figcaption><b>{q.by}</b><small>{q.source}</small></figcaption>
          {q !== own && <button className="link" onClick={() => setPicked(null)}>Today’s quote</button>}
          <button className="btn small" onClick={() => setPicked({ date, id: anotherQuote(pool, q.id).id })}><Shuffle size={16} aria-hidden />Randomise</button>
        </div>
      </figure>
    </section>
  )
}
