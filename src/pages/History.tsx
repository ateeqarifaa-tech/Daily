import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { deleteDay, refreshPlan } from '../data/actions'
import { store } from '../data/store'
import { addDays, addMonths, dateRange, daysInMonth, formatDate, mondayOf, monthName, monthOf, text, weekday, type ISODate } from '../lib/dates'
import { band } from '../lib/engine'
import { DAYS_AHEAD } from '../lib/defaults'
import { useStore } from '../ui/hooks'
import { Confirm, fmt, Sheet } from '../ui/kit'
import { go } from '../ui/route'
import { Day } from './Day'
import { DayNav, Explain, look, openDate } from './Today'

const BANDS = [['none', 'No record'], ['low', '0–39%'], ['mid', '40–69%'], ['good', '70–89%'], ['great', '90–100%'], ['planned', 'Filled in ahead']] as const
const Key = () => <ul className="key">{BANDS.map(([b, l]) => <li key={b}><i className={`cell ${b}`} />{l}</li>)}</ul>
const said = (d: ISODate, today: ISODate) => {
  const s = store.summary(d)
  if (d > today) return `${text(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}: ${s.tracked ? 'filled in ahead' : 'nothing recorded'}`
  return `${text(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}: ${band(s) === 'none' ? (s.tracked ? 'recorded, nothing scored' : 'nothing recorded') : `${s.overall.pct}%, ${s.xp} XP`}`
}

export function History({ today }: { today: ISODate }) {
  useStore()
  const last = addDays(today, DAYS_AHEAD)
  const [month, setMonth] = useState(monthOf(today))
  const [year, setYear] = useState(Number(today.slice(0, 4)))
  const tracked = store.trackedDays()
  const days = daysInMonth(month)
  const inMonth = tracked.filter(d => monthOf(d.date) === month)
  const pcts = inMonth.flatMap(d => (d.overall.pct == null ? [] : [d.overall.pct]))
  const journals = store.all('journal_entries').filter(j => j.went_well || j.improve || j.achievement || j.notes).sort((a, b) => (a.date > b.date ? -1 : 1))
  const firstYear = Number((tracked[0]?.date ?? today).slice(0, 4))
  return (
    <div className="page">
      <h1>History</h1>
      <div className="split">
        <section className="panel pad">
          <div className="monthbar">
            <button className="icon-btn" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft /></button>
            <h2 aria-live="polite">{monthName(month)}</h2>
            <button className="icon-btn" aria-label="Next month" disabled={month >= monthOf(last)} onClick={() => setMonth(addMonths(month, 1))}><ChevronRight /></button>
          </div>
          <div className="calendar">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <small key={d}>{d}</small>)}
            {days.map((d, i) => {
              const b = look(d, today)
              return (
                <button key={d} style={i ? undefined : { gridColumnStart: weekday(d) }} disabled={d > last} aria-label={said(d, today)} className={`cell ${b}${d === today ? ' now' : ''}`} onClick={() => openDate(d, today)}>
                  <b>{i + 1}</b>{b !== 'none' && b !== 'planned' && <small>{store.summary(d).overall.pct}%</small>}
                </button>
              )
            })}
          </div>
          <Key />
        </section>
        <section className="panel pad">
          <h2>In {monthName(month)}</h2>
          {inMonth.length ? (
            <dl className="facts">
              <div><dt>Days recorded</dt><dd>{inMonth.length}</dd></div>
              <div><dt>Average completion</dt><dd>{pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) + '%' : '–'}</dd></div>
              <div><dt>XP earned</dt><dd>{fmt(inMonth.reduce((n, d) => n + d.xp, 0))}</dd></div>
              <div><dt>Prayers recorded</dt><dd>{inMonth.reduce((n, d) => n + d.prayers.done, 0)} of {days.filter(d => d <= today && d >= tracked[0].date).length * 5}</dd></div>
            </dl>
          ) : <p className="muted">{month > monthOf(today) ? 'This month is still ahead. Tap any day to fill it in early.' : 'Nothing recorded this month. Tap any day to add entries to it.'}</p>}
          <h2 className="gap">Reflections</h2>
          {journals.length ? <ul className="journals">{journals.slice(0, 6).map(j => (
            <li key={j.id}><button onClick={() => go('day-' + j.date)}><small>{formatDate(j.date, store.settings.date_format)}</small><span>{j.achievement || j.went_well || j.notes || j.improve}</span></button></li>
          ))}</ul> : <p className="muted">Anything you write in a day’s Reflection appears here.</p>}
        </section>
      </div>
      <section className="panel pad">
        <div className="monthbar">
          <button className="icon-btn" aria-label="Previous year" disabled={year <= firstYear} onClick={() => setYear(year - 1)}><ChevronLeft /></button>
          <h2 aria-live="polite">{year}</h2>
          <button className="icon-btn" aria-label="Next year" disabled={year >= Number(last.slice(0, 4))} onClick={() => setYear(year + 1)}><ChevronRight /></button>
        </div>
        <Heatmap year={year} today={today} />
        <Key />
      </section>
    </div>
  )
}

function Heatmap({ year, today }: { year: number; today: ISODate }) {
  const box = useRef<HTMLDivElement>(null)
  const first = mondayOf(`${year}-01-01`)
  const all = dateRange(first, addDays(mondayOf(`${year}-12-31`), 6))
  useEffect(() => {
    // Open on the current month rather than on January.
    const el = box.current?.querySelector<HTMLElement>('.now')
    if (el && box.current) box.current.scrollLeft = el.offsetLeft - box.current.clientWidth + 60
  }, [year])
  return (
    <div className="heat" ref={box} tabIndex={0} role="group" aria-label={`Every day of ${year}`}>
      <div className="months">{Array.from({ length: 12 }, (_, m) => {
        const d = `${year}-${String(m + 1).padStart(2, '0')}-01`
        return <small key={m} style={{ gridColumnStart: Math.floor(all.indexOf(d) / 7) + 1 }}>{text(d, { month: 'short' })}</small>
      })}</div>
      <div className="grid">{all.map(d => d.startsWith(String(year))
        ? <button key={d} tabIndex={-1} title={said(d, today)} aria-label={said(d, today)} disabled={d > addDays(today, DAYS_AHEAD)} className={`cell ${look(d, today)}${d === today ? ' now' : ''}`} onClick={() => openDate(d, today)} />
        : <i key={d} />)}</div>
    </div>
  )
}

/** Any day that isn't today, before or after it. */
export function OtherDay({ date, today }: { date: ISODate; today: ISODate }) {
  useStore()
  const [ask, setAsk] = useState<'clear' | 'explain' | 'xp' | null>(null)
  const s = store.summary(date)
  const ahead = date > today
  const saved = store.get('daily_records', date)
  const xp = store.day(date).xp
  const pct = <button className="link" onClick={() => setAsk('explain')}>{s.overall.pct ?? 0}% complete</button>
  return (
    <div className="page">
      <div className="dayhead">
        <h1>{text(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h1>
        <p className="muted">{ahead
          ? s.tracked ? <>{pct} so far. XP is added when the day arrives.</> : 'Still to come. Anything you add is saved to this day, and its XP is added when the day arrives.'
          : s.tracked ? <>{pct} with <button className="link" onClick={() => setAsk('xp')}>{s.xp} XP</button></> : 'Nothing recorded yet. Anything you add is saved to this day.'}</p>
      </div>
      <DayNav date={date} today={today} />
      <Day date={date} />
      {saved && <div className="daytools">
        <p className="muted">{ahead ? 'This checklist follows your habits until the day is over.' : 'This checklist is kept as it was on the day.'}</p>
        {!ahead && <button className="btn" onClick={() => refreshPlan(date)}>Use my current habits instead</button>}
        <button className="btn danger-text" onClick={() => setAsk('clear')}>Clear this day</button>
      </div>}
      {ask === 'clear' && <Confirm title="Clear this day?" action="Clear this day" onNo={() => setAsk(null)} onYes={() => { deleteDay(date); setAsk(null) }}>
        <p>Everything recorded on {text(date, { weekday: 'long', day: 'numeric', month: 'long' })} will be removed, including prayers{ahead ? ' and notes' : `, notes and ${s.xp} XP`}. Other days stay as they are.</p>
      </Confirm>}
      {ask === 'explain' && <Explain sum={s} onClose={() => setAsk(null)} />}
      {ask === 'xp' && <Sheet title={`${s.xp} XP`} onClose={() => setAsk(null)}>
        {xp.length ? <ul className="ledger">{xp.map(x => <li key={x.id}><span className="grow">{store.day(date).plan?.find(p => p.id === x.source)?.name ?? store.habitName(x.source)}</span><b>{x.amount ? `+${x.amount}` : 'reversed'}</b></li>)}</ul> : <p className="muted">No XP was earned on this day.</p>}
      </Sheet>}
    </div>
  )
}
