import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { store } from '../data/store'
import { clockIn, addDays, dateRange, mondayOf, text, type ISODate } from '../lib/dates'
import { DAYS_AHEAD, PRIORITIES, SPIRITUAL } from '../lib/defaults'
import { band, medalFor, streakOf, type DaySummary } from '../lib/engine'
import { go } from '../ui/route'
import { DayRing, MedalCoin } from '../ui/art'
import { useStore } from '../ui/hooks'
import { Bar, fmt, Sheet } from '../ui/kit'
import { Day } from './Day'
import { DailyQuote } from './Quote'

export function dailyStreak(today: ISODate) {
  const s = store.settings
  const days = store.trackedDays()
  return streakOf(days[0]?.date ?? addDays(today, 1), today, s.grace_days, d => {
    const x = store.summary(d)
    return x.tracked && (x.overall.pct ?? 0) >= s.streak_threshold ? 'hit' : 'miss'
  })
}

export function Today({ date }: { date: ISODate }) {
  useStore()
  const [explain, setExplain] = useState(false)
  const s = store.settings
  const sum = store.summary(date)
  const lifetime = store.lifetimeXp()
  const medal = medalFor(lifetime, s.medals)
  const streak = dailyStreak(date)
  const { hour } = clockIn(s.timezone)
  const hello = hour >= 4 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening'
  const yesterday = addDays(date, -1)
  const lines = sum.lines.filter(l => l.counted && l.category !== SPIRITUAL && !s.excluded.includes(l.category))
  return (
    <div className="page">
      <header className="hero">
        <button className="ringbtn" onClick={() => setExplain(true)} aria-label={`${sum.overall.pct ?? 0}% complete, ${sum.overall.done} of ${sum.overall.total} objectives. See how this is worked out`}>
          <DayRing lines={lines} pct={sum.overall.pct} />
        </button>
        <div className="hello">
          <h1>{hello}{s.display_name && `, ${s.display_name}`}</h1>
          <p>{text(date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <p className="muted">{sum.overall.total ? `${sum.overall.done} of ${sum.overall.total} objectives done` : 'Nothing scheduled to score today'}</p>
        </div>
        <button className="stat" onClick={() => go('progress')}><b className="gold">{fmt(sum.xp)}</b><small>XP today</small></button>
        <button className="stat" onClick={() => go('progress')}><b>{streak.current}</b><small>day streak</small></button>
        <button className="medalstat" onClick={() => go('progress')}>
          <MedalCoin level={medal.level} size={52} />
          <span className="grow"><b>{medal.name}</b><small>{medal.next ? `${fmt(medal.toNext)} XP to ${['', 'Silver', 'Gold', 'Platinum'][medal.level + 1]}` : `${fmt(lifetime)} XP`}</small><Bar value={medal.progress} tone="gold" label={`Progress to the next medal, ${fmt(lifetime)} XP so far`} /></span>
        </button>
      </header>
      {s.show_quote && <DailyQuote date={date} />}
      <DayNav date={date} today={date} />
      {hour < 5 && <button className="notice" onClick={() => go('day-' + yesterday)}>It’s past midnight. Finish {text(yesterday, { weekday: 'long' })}’s entries</button>}
      <Day date={date} />
      {explain && <Explain sum={sum} onClose={() => setExplain(false)} />}
    </div>
  )
}

export const openDate = (d: ISODate, today: ISODate) => go(d === today ? 'today' : 'day-' + d)
/** How a day looks in the week strip, calendar and year view. Days ahead are never shown as good or bad. */
export function look(d: ISODate, today: ISODate) {
  const s = store.summary(d)
  return d > today ? (s.tracked ? 'planned' : 'none') : band(s)
}

/** Step to the day before or after, or jump back to today. */
export function DayNav({ date, today }: { date: ISODate; today: ISODate }) {
  const before = addDays(date, -1), after = addDays(date, 1)
  const name = (d: ISODate) => d === today ? 'Today' : d === addDays(today, -1) ? 'Yesterday' : d === addDays(today, 1) ? 'Tomorrow' : text(d, { weekday: 'short', day: 'numeric', month: 'short' })
  const full = (d: ISODate) => text(d, { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <div className="daynav">
      <div className="daybar">
        <button className="btn" aria-label={`Previous day, ${full(before)}`} onClick={() => openDate(before, today)}><ChevronLeft size={18} aria-hidden />{name(before)}</button>
        {date !== today && <button className="link" onClick={() => go('today')}>Back to today</button>}
        <button className="btn" aria-label={`Next day, ${full(after)}`} disabled={after > addDays(today, DAYS_AHEAD)} onClick={() => openDate(after, today)}>{name(after)}<ChevronRight size={18} aria-hidden /></button>
      </div>
      <WeekStrip date={date} today={today} />
    </div>
  )
}

function WeekStrip({ date, today }: { date: ISODate; today: ISODate }) {
  const mon = mondayOf(date)
  return (
    <nav className="week" aria-label="This week">
      {dateRange(mon, addDays(mon, 6)).map(d => {
        const s = store.summary(d)
        const b = look(d, today)
        return (
          <button key={d} disabled={d > addDays(today, DAYS_AHEAD)} aria-current={d === date ? 'date' : undefined} onClick={() => openDate(d, today)}
            aria-label={`${text(d, { weekday: 'long', day: 'numeric', month: 'long' })}${b === 'planned' ? ', planned' : b === 'none' ? ', nothing recorded' : `, ${s.overall.pct}%`}`}>
            <small>{text(d, { weekday: 'narrow' })}</small><b className={`cell ${b}`}>{Number(d.slice(8))}</b>
          </button>
        )
      })}
    </nav>
  )
}

export function Explain({ sum, onClose }: { sum: DaySummary; onClose: () => void }) {
  const s = store.settings
  const cats = s.categories.filter(c => sum.lines.some(l => l.category === c.id))
  const why = { optional: 'optional, never counted', weekly: 'weekly, counts on days you do it', log: 'recorded only' }
  return (
    <Sheet title={`${sum.overall.done} of ${sum.overall.total} is ${sum.overall.pct ?? 0}%`} onClose={onClose}>
      <p className="muted">Each scheduled habit is one objective, and so is each of your top three. Your percentage is the number done divided by the number that count.</p>
      {cats.map(c => {
        const out = c.id === SPIRITUAL || s.excluded.includes(c.id)
        const t = sum.categories[c.id]
        return (
          <div key={c.id} className="explain">
            <h3><span className="grow">{c.name}</span>{out ? <small>kept separate</small> : t.total > 0 && <small>{t.done} of {t.total}</small>}</h3>
            {c.id === SPIRITUAL ? <p className="muted">Prayers and spiritual habits have their own record. They never affect this percentage or your XP.</p>
              : <ul>{sum.lines.filter(l => l.category === c.id).map(l => <li key={l.id} className={l.done ? 'done' : ''}><span className="grow">{l.name}</span><small>{l.why ? why[l.why] : l.done ? 'done' : 'not yet'}</small></li>)}</ul>}
          </div>
        )
      })}
      {!sum.lines.some(l => l.category === PRIORITIES) && <p className="muted">Top-three slots only count once you write something in them.</p>}
    </Sheet>
  )
}
