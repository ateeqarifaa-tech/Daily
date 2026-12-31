/** One day, editable. Today and every past day in History use this same screen. */
import { Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { planFor, removePriority, setEntry, setJournal, setPrayer, setPriority } from '../data/actions'
import { store } from '../data/store'
import { addDays, mondayOf, dateRange, text, weekday, type ISODate } from '../lib/dates'
import { GENERIC_LIMIT, LIMITS, PRAYERS, PRIORITIES, SPIRITUAL, TOP_THREE } from '../lib/defaults'
import { isDone, progressOf, type Tally } from '../lib/engine'
import type { HabitEntry, PlanItem, PrayerKey } from '../lib/types'
import { useStore } from '../ui/hooks'
import { Icon } from '../ui/icons'
import { Bar, Choice, fmt, NumberBox, Section, TextBox, Tick } from '../ui/kit'

export function Day({ date }: { date: ISODate }) {
  useStore()
  const s = store.settings
  const day = store.day(date)
  const plan = planFor(date)
  const summary = store.summary(date)
  const known = new Map(s.categories.map(c => [c.id, c]))
  const groups = s.categories.filter(c => !c.deleted || plan.some(p => p.category === c.id))
  const lost = plan.filter(p => !known.has(p.category))

  const items = (cat: string) => plan.filter(p => p.category === cat)
  const count = (t: Tally | undefined) => t && t.total > 0 ? <span className={t.done === t.total ? 'count full' : 'count'}>{t.done} of {t.total}</span> : null
  const list = (its: PlanItem[]) => {
    const plain = its.filter(i => i.kind === 'check' && !i.minutes && i.builtin !== 'workout')
    const rich = its.filter(i => !plain.includes(i))
    return (
      <>
        {rich.map(i => <Rich key={i.id} item={i} date={date} entry={day.entries.get(i.id)} auto={i.kind === 'auto' && isDone(i, undefined, day.priorities)} />)}
        {plain.length > 0 && <div className="tiles">{plain.map(i => <Tile key={i.id} item={i} date={date} on={!!day.entries.get(i.id)?.done} />)}</div>}
      </>
    )
  }
  const section = (id: string) => {
    const c = known.get(id)!
    const icon = <Icon name={c.icon} />
    if (id === SPIRITUAL) return (
      <Section key={id} id={id} title={c.name} icon={icon} aside={count(summary.prayers)}>
        <Prayers date={date} prayers={day.prayers} tahajjud={s.show_tahajjud} />
        {list(items(id))}
      </Section>
    )
    if (id === PRIORITIES) return <Section key={id} id={id} title={c.name} icon={icon} aside={count(summary.categories[PRIORITIES])}><TopThree date={date} /></Section>
    if (!items(id).length) return null
    return <Section key={id} id={id} title={c.name} icon={icon} aside={count(summary.categories[id])}>{list(items(id))}</Section>
  }
  const left = groups.filter(c => c.id === SPIRITUAL || c.id === 'physical')
  const right = groups.filter(c => !left.includes(c))
  return (
    <div className="day" key={date}>
      <div className="col">{left.map(c => section(c.id))}</div>
      <div className="col">
        {right.map(c => section(c.id))}
        {lost.length > 0 && <Section id="other" title="Other">{list(lost)}</Section>}
        {s.show_journal && <Journal date={date} />}
      </div>
    </div>
  )
}

function Prayers({ date, prayers, tahajjud }: { date: ISODate; prayers: Map<PrayerKey, boolean>; tahajjud: boolean }) {
  const week = dateRange(mondayOf(date), date)
  const done = week.reduce((n, d) => n + store.summary(d).prayers.done, 0)
  const flip = (k: PrayerKey) => setPrayer(date, k, !prayers.get(k))
  return (
    <>
      <div className="prayers">
        {PRAYERS.map(p => (
          <button key={p.key} role="checkbox" aria-checked={!!prayers.get(p.key)} onClick={() => flip(p.key)}><Tick on={!!prayers.get(p.key)} />{p.name}</button>
        ))}
      </div>
      <div className="line subtle">
        {tahajjud && <button className="tahajjud" role="checkbox" aria-checked={!!prayers.get('tahajjud')} onClick={() => flip('tahajjud')}><Tick on={!!prayers.get('tahajjud')} /><span>Tahajjud <small>optional</small></span></button>}
        <small className="end">{done} of {week.length * 5} {weekday(date) === 1 ? 'today' : 'since Monday'}</small>
      </div>
    </>
  )
}

const optionalNote = (i: PlanItem) => (i.optional ? 'optional' : '')
function weekNote(item: PlanItem, date: ISODate) {
  const mon = mondayOf(date)
  const n = dateRange(mon, addDays(mon, 6)).filter(d => store.day(d).entries.get(item.id)?.done).length
  return `${n} of ${item.times_per_week} this week`
}
function Tile({ item, date, on }: { item: PlanItem; date: ISODate; on: boolean }) {
  const note = item.frequency === 'weekly' ? weekNote(item, date) : optionalNote(item)
  return (
    <button className="tile" role="checkbox" aria-checked={on} onClick={() => setEntry(date, item.id, { done: !on })}>
      <Tick on={on} /><span className="grow">{item.name}{note && <small>{note}</small>}</span>
    </button>
  )
}

function Rich({ item, date, entry, auto }: { item: PlanItem; date: ISODate; entry?: HabitEntry; auto: boolean }) {
  if (item.kind === 'number') return <NumberRow item={item} date={date} entry={entry} />
  const on = item.kind === 'auto' ? auto : !!entry?.done
  const x = entry?.extras ?? {}
  const note = item.kind === 'auto' ? 'ticks itself when your top three are done' : item.frequency === 'weekly' ? weekNote(item, date) : optionalNote(item)
  return (
    <div className="row">
      <div className="line">
        {item.kind === 'auto'
          ? <div className="checkline auto"><Tick on={on} /><span className="grow">{item.name}<small>{note}</small></span></div>
          : <button className="checkline" role="checkbox" aria-checked={on} onClick={() => setEntry(date, item.id, { done: !on })}><Tick on={on} /><span className="grow">{item.name}{note && <small>{note}</small>}</span></button>}
        {item.minutes && <NumberBox label={`${item.name}: minutes`} value={x.minutes ?? null} unit="min" max={1440} onSave={v => setEntry(date, item.id, { extras: { minutes: v ?? undefined } })} />}
      </div>
      {item.builtin === 'workout' && (on || x.type || x.minutes || x.notes) && (
        <div className="more">
          <Choice label="Workout type" value={x.type ?? ''} options={store.settings.workout_types.map(t => ({ value: t, label: t }))} onChange={t => setEntry(date, item.id, { extras: { type: t === x.type ? '' : t } })} />
          <div className="pair">
            <NumberBox label="Workout duration in minutes" value={x.minutes ?? null} unit="min" max={1440} onSave={v => setEntry(date, item.id, { extras: { minutes: v ?? undefined } })} />
            <TextBox label="Workout notes" hideLabel placeholder="Notes" max={2000} value={x.notes ?? ''} onSave={v => setEntry(date, item.id, { extras: { notes: v } })} />
          </div>
        </div>
      )}
    </div>
  )
}

function NumberRow({ item, date, entry }: { item: PlanItem; date: ISODate; entry?: HabitEntry }) {
  const water = item.builtin === 'water'
  const litres = water && store.settings.water_unit === 'L'
  const scale = litres ? 1000 : 1
  const unit = litres ? 'L' : item.unit
  const lim = (item.builtin && LIMITS[item.builtin]) || GENERIC_LIMIT
  const digits = litres ? 2 : lim.decimals
  const v = entry?.value ?? null
  const done = isDone(item, entry, [])
  const show = (n: number) => fmt(n / scale, digits)
  const save = (n: number | null) => setEntry(date, item.id, { value: n })
  const goal = item.target == null ? '' : item.target_mode === 'log' ? 'recorded only'
    : item.target_mode === 'range' ? `aim for ${show(item.target)}–${show(item.target_high ?? item.target)} ${unit}`
    : item.target_mode === 'max' ? `up to ${show(item.target)} ${unit}` : `of ${show(item.target)} ${unit}`
  let state = ''
  if (v != null && item.target != null) {
    if (item.target_mode === 'range') state = done ? 'in range' : v < item.target ? `${show(item.target - v)} below range` : `${show(v - (item.target_high ?? v))} above range`
    else if (item.target_mode === 'min') state = done ? 'target reached' : `${Math.floor(progressOf(item, entry) * 100)}%`
    else if (item.target_mode === 'max') state = done ? 'within limit' : 'over limit'
  }
  return (
    <div className={done ? 'row met' : 'row'}>
      <div className="line">
        <span className="ico"><Icon name={item.icon} size={20} /></span>
        <span className="grow">{item.name}<small>{goal}{state && <b className={done ? 'ok' : ''}>, {state}</b>}{item.optional ? ', optional' : ''}</small></span>
        <NumberBox label={`${item.name}, ${unit}`} value={v == null ? null : v / scale} unit={unit === 'steps' ? undefined : unit === 'hours' ? 'h' : unit} max={lim.max / scale} decimals={digits} onSave={n => save(n == null ? null : Math.round(n * scale * 100) / 100)} />
      </div>
      {item.target_mode !== 'log' && item.target != null && (item.target_mode === 'range'
        ? <RangeBar v={v} low={item.target} high={item.target_high ?? item.target} />
        : <Bar value={progressOf(item, entry)} tone={done ? 'green' : 'blue'} />)}
      {water && (
        <div className="quick">
          <button className="btn small" aria-label="Take away 250 ml" disabled={!v} onClick={() => save(Math.max(0, (v ?? 0) - 250))}><Minus size={15} /></button>
          {[250, 500, 1000].map(n => <button key={n} className="btn small" onClick={() => save(Math.min(lim.max, (v ?? 0) + n))}>+{n === 1000 ? '1 L' : `${n} ml`}</button>)}
        </div>
      )}
      {item.builtin === 'sleep' && (
        <div className="quality">
          <small>Night of {text(addDays(date, -1), { weekday: 'short' })} into {text(date, { weekday: 'short' })}</small>
          <span role="radiogroup" aria-label="Sleep quality, 1 to 5"><small>Quality</small>{[1, 2, 3, 4, 5].map(q => (
            <button key={q} role="radio" aria-checked={entry?.extras.quality === q} aria-label={`${q} of 5`} className={q <= (entry?.extras.quality ?? 0) ? 'on' : ''} onClick={() => setEntry(date, item.id, { extras: { quality: entry?.extras.quality === q ? undefined : q } })}>{q}</button>
          ))}</span>
        </div>
      )}
    </div>
  )
}
/** Ranges get a band to land in, not a bar to fill or empty: less is not treated as better. */
function RangeBar({ v, low, high }: { v: number | null; low: number; high: number }) {
  const max = Math.max(high * 1.35, (v ?? 0) * 1.05)
  return <span className="rangebar" aria-hidden><i style={{ left: `${(low / max) * 100}%`, width: `${((high - low) / max) * 100}%` }} />{v != null && <b style={{ left: `${(v / max) * 100}%` }} />}</span>
}

function TopThree({ date }: { date: ISODate }) {
  const list = store.day(date).priorities
  const [open, setOpen] = useState<number | null>(null)
  const extras = list.filter(p => p.position >= TOP_THREE).map(p => p.position)
  const slots = [0, 1, 2, ...extras]
  const next = Math.max(2, ...extras) + 1
  return (
    <>
      {slots.map(i => {
        const p = list.find(x => x.position === i)
        return (
          <div className="row" key={i}>
            <div className="line prio">
              <button className="bare" role="checkbox" aria-checked={!!p?.done} aria-label={`Priority ${i + 1} done`} disabled={!p?.title.trim()} onClick={() => setPriority(date, i, { done: !p?.done })}><Tick on={!!p?.done} /></button>
              <span className={p?.done ? 'grow struck' : 'grow'}><TextBox hideLabel label={`Priority ${i + 1}`} placeholder={i < TOP_THREE ? ['Most important thing', 'Second', 'Third'][i] : 'Additional task'} value={p?.title ?? ''} onSave={title => setPriority(date, i, { title })} /></span>
              {i >= TOP_THREE
                ? <button className="link" onClick={() => removePriority(date, i)}>Remove</button>
                : !!p?.title && <button className="link" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{p.notes ? 'Notes' : 'Add note'}</button>}
            </div>
            {(open === i || (i >= TOP_THREE && p?.title)) && <div className="more"><TextBox area hideLabel label={`Notes for priority ${i + 1}`} placeholder="Notes" max={5000} value={p?.notes ?? ''} onSave={notes => setPriority(date, i, { notes })} /></div>}
          </div>
        )
      })}
      {extras.length < 7 && <button className="line addline" onClick={() => setPriority(date, next, { title: '' })}><Plus size={16} />Additional task <small>doesn’t affect your percentage</small></button>}
    </>
  )
}

function Journal({ date }: { date: ISODate }) {
  const j = store.day(date).journal
  const has = !!(j && (j.went_well || j.improve || j.achievement || j.notes))
  const box = (k: 'went_well' | 'improve' | 'achievement' | 'notes', label: string) => <TextBox area label={label} max={20000} value={j?.[k] ?? ''} onSave={v => setJournal(date, { [k]: v })} />
  return (
    <Section id="journal" title="Reflection" icon={<Icon name="PenLine" />} startOpen={false} aside={<span className="count">{has ? 'written' : 'optional'}</span>}>
      <div className="journal">
        {box('went_well', 'What went well today?')}
        {box('improve', 'What could I improve tomorrow?')}
        {box('achievement', 'What was my biggest achievement today?')}
        {box('notes', 'Notes')}
      </div>
    </Section>
  )
}
