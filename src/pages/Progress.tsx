import { useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { Area, AreaChart, Bar as RBar, BarChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { store } from '../data/store'
import { addDays, addMonths, dateRange, daysBetween, daysInMonth, formatDate, mondayOf, monthName, monthOf, text, weekday, type ISODate } from '../lib/dates'
import { BADGES, PRAYERS, SPIRITUAL } from '../lib/defaults'
import { isDone, MEDALS, medalFor, streakOf, weeklyStreak, type Mark } from '../lib/engine'
import { byWeek, describe, LONG_RANGE, mean, rangeFrom, trend, type Point, type RangeKey } from '../lib/stats'
import type { PlanItem } from '../lib/types'
import { MedalCoin } from '../ui/art'
import { useRemembered, useStore } from '../ui/hooks'
import { Icon } from '../ui/icons'
import { Bar, Choice, fmt } from '../ui/kit'
import { dailyStreak } from './Today'

type Tab = 'overview' | 'xp' | 'health' | 'prayer' | 'habits' | 'months'
const TABS: { value: Tab; label: string }[] = [
  { value: 'overview', label: 'Overview' }, { value: 'xp', label: 'XP and medals' }, { value: 'health', label: 'Health' },
  { value: 'prayer', label: 'Prayer' }, { value: 'habits', label: 'Habits' }, { value: 'months', label: 'Months' },
]
const RANGES: { value: RangeKey; label: string }[] = [
  { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '180', label: '6 months' },
  { value: '365', label: '1 year' }, { value: 'all', label: 'All time' }, { value: 'custom', label: 'Custom' },
]

export default function Progress({ today }: { today: ISODate }) {
  const v = useStore()
  const [tab, setTab] = useRemembered<Tab>('tab', 'overview')
  const [range, setRange] = useRemembered<RangeKey>('range', '30')
  const [custom, setCustom] = useState({ from: addDays(today, -13), to: today })
  const tracked = store.trackedDays()
  const first = tracked[0]?.date ?? today
  const { from, to } = rangeFrom(range, today, first, custom)
  const dates = useMemo(() => dateRange(from, to), [from, to])
  if (!tracked.length) return (
    <div className="page"><h1>Progress</h1><div className="empty"><MedalCoin level={0} size={88} /><h2>Your first graph starts today</h2><p className="muted">Tick something off or enter a number on Today. Everything here is drawn from what you record, so there is nothing to show until you do.</p></div></div>
  )
  const p: Props = { dates, today, v }
  return (
    <div className="page">
      <h1>Progress</h1>
      <Choice label="Section" value={tab} options={TABS} onChange={setTab} />
      {tab !== 'months' && <div className="ranges">
        <Choice label="Period" value={range} options={RANGES} onChange={setRange} />
        {range === 'custom' && <div className="pair dates">
          <label>From<input type="date" value={custom.from} max={today} onChange={e => e.target.value && setCustom({ ...custom, from: e.target.value })} /></label>
          <label>To<input type="date" value={custom.to} max={today} onChange={e => e.target.value && setCustom({ ...custom, to: e.target.value })} /></label>
        </div>}
      </div>}
      {tab === 'overview' && <Overview {...p} />}
      {tab === 'xp' && <Xp {...p} />}
      {tab === 'health' && <Health {...p} />}
      {tab === 'prayer' && <Prayer {...p} />}
      {tab === 'habits' && <Habits {...p} />}
      {tab === 'months' && <Months {...p} />}
    </div>
  )
}
interface Props { dates: ISODate[]; today: ISODate; v: number }

/* --------------------------------------------------------- chart pieces */

const nice = (d: ISODate) => formatDate(d, store.settings.date_format)
const axis = { tick: { fill: 'var(--muted)', fontSize: 12 }, tickLine: false, axisLine: false } as const
const grid = <CartesianGrid vertical={false} stroke="var(--line)" />

/** Round axis marks: 0, 5k, 10k rather than 0, 4.7k, 9.4k. */
export function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1]
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(x => x >= raw)!
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => Number((i * step).toPrecision(6)))
}
function Tip({ active, payload, weekly, show }: { active?: boolean; payload?: readonly { payload: Point & Record<string, unknown> }[]; weekly: boolean; show: (p: Point & Record<string, unknown>) => ReactNode }) {
  const p = active && payload?.[0]?.payload
  if (!p) return null
  return <div className="tip"><small>{weekly ? `Week of ${nice(p.date)}` : `${text(p.date, { weekday: 'short' })} ${nice(p.date)}`}</small>{show(p)}</div>
}
/** One finding, its key figures, the chart, and the same numbers as a table. */
function Card({ title, facts, children, rows, head, note }: { title: string; facts?: [string, ReactNode][]; children: ReactNode; rows?: ReactNode[][]; head?: string[]; note?: string }) {
  const [table, setTable] = useState(false)
  return (
    <section className="panel pad card">
      <header><h2>{title}</h2>{rows && <button className="link" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show graph' : 'Show table'}</button>}</header>
      {facts && <dl className="facts">{facts.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>}
      {table && rows ? <div className="scroll table"><table><thead><tr>{head!.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div> : children}
      {note && <p className="muted note">{note}</p>}
    </section>
  )
}
const Chart = ({ children, label, h = 220 }: { children: ReactElement; label: string; h?: number }) => (
  <div className="chart" role="img" aria-label={label} style={{ height: h }}><ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: h }}>{children}</ResponsiveContainer></div>
)
const tickDate = (n: number) => (d: ISODate) => text(d, n > 200 ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' })
const trendText = (t: number | null, unit: string, digits = 0) => t == null ? 'Needs 5 days' : Math.abs(t) < (digits ? 0.05 : 0.5) ? 'Steady' : `${t > 0 ? 'Up' : 'Down'} ${fmt(Math.abs(t), digits)}${unit} a week`

function Measure({ id, dates, scale = 1, digits = 0, unit, kind }: { id: string; dates: ISODate[]; scale?: number; digits?: number; unit: string; kind: 'bar' | 'line' }) {
  const habit = store.get('habits', id)
  const name = store.habitName(id)
  const raw = dates.map(date => {
    const value = store.day(date).entries.get(id)?.value
    const item = store.get('daily_records', date)?.plan.find(p => p.id === id)
    return { date, value: value == null ? null : value / scale, target: item?.target != null ? item.target / scale : null, high: item?.target_high != null ? item.target_high / scale : null, met: value != null && !!item && isDone(item, { value } as never, []) }
  })
  const weekly = dates.length > LONG_RANGE
  const data: (Point & Record<string, unknown>)[] = weekly ? byWeek(raw).map(p => ({ ...p })) : raw
  const d = describe(raw)
  const target = habit?.target != null ? habit.target / scale : null
  const high = habit?.target_mode === 'range' && habit.target_high != null ? habit.target_high / scale : null
  const n = (x: number) => `${fmt(x, digits)}${unit}`
  if (!d) return <section className="panel pad card"><header><h2>{name}</h2></header><p className="muted">Nothing entered in this period.</p></section>
  const met = raw.filter(r => r.met).length
  const facts: [string, ReactNode][] = [
    ['Average', n(d.average)],
    ...(id === 'h_steps' ? [['Total', n(d.total)] as [string, ReactNode]] : []),
    [id === 'h_calories' ? 'Highest' : 'Best', <>{n(d.best.value)} <small>{nice(d.best.date)}</small></>],
    ...(id === 'h_calories' ? [['Lowest', <>{n(d.worst.value)} <small>{nice(d.worst.date)}</small></>] as [string, ReactNode]] : []),
    [high ? 'In range' : 'Target met', `${met} of ${d.count} days`],
  ]
  const ticks = niceTicks(Math.max(...data.map(x => x.value ?? 0), high ?? target ?? 0))
  const common = [
    grid,
    <XAxis key="x" dataKey="date" tickFormatter={tickDate(dates.length)} minTickGap={28} {...axis} />,
    <YAxis key="y" width={48} tickFormatter={x => (x >= 1000 ? `${fmt(x / 1000, 1)}k` : fmt(x, 1))} ticks={ticks} domain={[0, ticks.at(-1)!]} {...axis} />,
    <Tooltip key="t" cursor={{ fill: 'var(--hover)', stroke: 'var(--muted)' }} content={<Tip weekly={weekly} show={p => <><b>{p.value == null ? 'Nothing entered' : n(p.value)}</b>{!weekly && p.target != null && <span>{p.high != null ? `Range ${n(p.target as number)}–${n(p.high as number)}` : `Target ${n(p.target as number)}`}</span>}</>} />} />,
    high != null ? <ReferenceArea key="r" y1={target!} y2={high} fill="var(--green)" fillOpacity={0.14} />
      : target != null && <ReferenceLine key="r" y={target} stroke="var(--text)" strokeOpacity={0.55} strokeDasharray="4 4" />,
  ]
  return (
    <Card title={name} facts={facts} head={['Date', name, 'Target']} rows={raw.filter(r => r.value != null).reverse().map(r => [nice(r.date), n(r.value!), r.target == null ? '' : r.high != null ? `${n(r.target)}–${n(r.high)}` : n(r.target)])}
      note={weekly ? 'Weekly averages, to keep a long period readable.' : high != null ? 'The shaded band is your current range.' : target != null ? 'The dashed line is your current target.' : undefined}>
      <Chart label={`${name}. Average ${n(d.average)} over ${d.count} recorded days.`}>
        {kind === 'bar'
          ? <BarChart data={data} margin={{ left: 0, right: 4, top: 6 }} barCategoryGap={dates.length > 60 && !weekly ? 1 : '18%'}>{common}<RBar dataKey="value" fill="var(--blue)" radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false} /></BarChart>
          : <LineChart data={data} margin={{ left: 0, right: 8, top: 6 }}>{common}<Line dataKey="value" stroke="var(--blue)" strokeWidth={2} dot={d.count < 40 ? { r: 2.5, fill: 'var(--blue)', strokeWidth: 0 } : false} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} /></LineChart>}
      </Chart>
    </Card>
  )
}

/* ------------------------------------------------------------- overview */

function Overview({ dates, today }: Props) {
  const raw = dates.map(date => { const s = store.summary(date); return { date, value: s.tracked ? s.overall.pct : null } })
  const weekly = dates.length > LONG_RANGE
  const d = describe(raw)
  const cats = store.settings.categories.filter(c => c.id !== SPIRITUAL && !c.deleted)
  const catRows = cats.map(c => {
    const t = dates.map(x => store.summary(x)).filter(s => s.tracked).map(s => s.categories[c.id]).filter(t => t?.total)
    const done = t.reduce((n, x) => n + x.done, 0), total = t.reduce((n, x) => n + x.total, 0)
    return { c, pct: total ? done / total : null }
  }).filter(r => r.pct != null)
  return (
    <div className="cards">
      <div className="wide">{d ? (
        <Card title="Daily completion" facts={[['Average', `${Math.round(d.average)}%`], ['Best day', <>{d.best.value}% <small>{nice(d.best.date)}</small></>], ['Lowest day', <>{d.worst.value}% <small>{nice(d.worst.date)}</small></>], ['Trend', trendText(trend(raw), ' points')]]}
          head={['Date', 'Completion']} rows={raw.filter(r => r.value != null).reverse().map(r => [nice(r.date), `${r.value}%`])}
          note={`${weekly ? 'Weekly averages, to keep a long period readable. ' : ''}Days with nothing recorded are left out, not counted as zero. The dashed line is your average.`}>
          <Chart label={`Daily completion, average ${Math.round(d.average)}%`} h={260}>
            <AreaChart data={weekly ? byWeek(raw) : raw} margin={{ left: 0, right: 8, top: 6 }}>
              {grid}<XAxis dataKey="date" tickFormatter={tickDate(dates.length)} minTickGap={28} {...axis} /><YAxis width={48} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={x => x + '%'} {...axis} />
              <Tooltip cursor={{ stroke: 'var(--muted)' }} content={<Tip weekly={weekly} show={p => <b>{p.value == null ? 'Nothing recorded' : `${Math.round(p.value)}%`}</b>} />} />
              <ReferenceLine y={d.average} stroke="var(--text)" strokeOpacity={0.55} strokeDasharray="4 4" />
              <Area dataKey="value" stroke="var(--green)" strokeWidth={2} fill="var(--green)" fillOpacity={0.12} dot={d.count < 40 ? { r: 2.5, fill: 'var(--green)', strokeWidth: 0, fillOpacity: 1 } : false} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} />
            </AreaChart>
          </Chart>
        </Card>
      ) : <Empty what="completion" />}</div>
      <WeekCompare today={today} />
      {catRows.length > 0 && <Card title="By category" note="Share of counted objectives completed in this period.">
        <ul className="hbars">{catRows.map(({ c, pct }) => <li key={c.id}><span className="grow">{c.name}</span><b>{Math.round(pct! * 100)}%</b><Bar value={pct!} /></li>)}</ul>
      </Card>}
    </div>
  )
}
const Empty = ({ what }: { what: string }) => <section className="panel pad card"><p className="muted">No {what} recorded in this period. Try a longer one.</p></section>

function weekFigures(days: ISODate[]) {
  const s = days.map(d => store.summary(d)).filter(x => x.tracked)
  const val = (id: string) => mean(s.flatMap(x => store.day(x.date).entries.get(id)?.value ?? []))
  return {
    completion: mean(s.flatMap(x => x.overall.pct ?? [])), xp: s.reduce((n, x) => n + x.xp, 0), habits: s.reduce((n, x) => n + x.habitsDone, 0),
    steps: val('h_steps'), protein: val('h_protein'), calories: val('h_calories'), sleep: val('h_sleep'), days: s.length,
  }
}
function WeekCompare({ today }: { today: ISODate }) {
  const mon = mondayOf(today), n = weekday(today)
  const a = weekFigures(dateRange(mon, today)), b = weekFigures(dateRange(addDays(mon, -7), addDays(mon, n - 8)))
  const rows: [string, number | null, number | null, string, number, boolean][] = [
    ['Completion', a.completion, b.completion, '%', 0, true], ['XP', a.xp, b.xp, '', 0, true], ['Habits done', a.habits, b.habits, '', 0, true],
    ['Steps', a.steps, b.steps, '', 0, true], ['Protein', a.protein, b.protein, ' g', 0, true], ['Calories', a.calories, b.calories, '', 0, false], ['Sleep', a.sleep, b.sleep, ' h', 1, true],
  ]
  return (
    <Card title="This week and last" note={`XP and habits are totals; the rest are daily averages.${n < 7 ? ` Both weeks run Monday to ${text(today, { weekday: 'long' })}, so the comparison is fair.` : ''}`}>
      <div className="scroll"><table className="compare"><thead><tr><th /><th>This week</th><th>Last week</th><th>Change</th></tr></thead><tbody>
        {rows.map(([k, x, y, u, dg, good]) => {
          const diff = x != null && y != null ? x - y : null
          const flat = diff != null && Math.abs(diff) < (dg ? 0.05 : 0.5)
          return <tr key={k}><th>{k}</th><td>{x == null ? '–' : fmt(x, dg) + u}</td><td>{y == null ? '–' : fmt(y, dg) + u}</td>
            <td className={good && diff && !flat ? (diff > 0 ? 'up' : 'down') : ''}>{diff == null || (!b.days) ? '–' : flat ? 'Same' : <>{diff > 0 ? '+' : '−'}{fmt(Math.abs(diff), dg)}{u === '%' ? ' pts' : u}{u !== '%' && y ? <small> {diff > 0 ? '+' : '−'}{Math.abs(Math.round((diff / y) * 100))}%</small> : null}</>}</td></tr>
        })}
      </tbody></table></div>
    </Card>
  )
}

/* ------------------------------------------------------------------- XP */

function Xp({ dates, today }: Props) {
  const s = store.settings
  const life = store.lifetimeXp()
  const medal = medalFor(life, s.medals)
  const by = new Map<ISODate, number>()
  for (const x of store.all('xp_transactions')) by.set(x.date, (by.get(x.date) ?? 0) + x.amount)
  let sum = 0
  for (const [d, n] of by) if (d < dates[0]) sum += n
  const data = dates.map(date => ({ date, earned: by.get(date) ?? 0, value: (sum += by.get(date) ?? 0) }))
  const total = (from: ISODate) => [...by].reduce((n, [d, x]) => (d >= from && d <= today ? n + x : n), 0)
  const streak = dailyStreak(today)
  const lines = s.medals.map((t, i) => ({ t, i })).filter(m => m.i && m.t <= sum * 1.15 && m.t >= data[0].value * 0.9)
  const reached = (level: number) => { let n = 0; for (const [d, x] of [...by].sort()) { n += x; if (n >= s.medals[level]) return d } return null }
  return (
    <div className="cards">
      <section className="panel pad card wide">
        <div className="medals">{MEDALS.map((m, i) => {
          const day = i && i <= medal.level ? reached(i) : null
          return <div key={m} className={i === medal.level ? 'medal now' : 'medal'}><MedalCoin level={i} size={i === medal.level ? 104 : 76} locked={i > medal.level} /><b>{m}</b><small>{i > medal.level ? `${fmt(s.medals[i])} XP` : day ? nice(day) : 'Reached'}</small></div>
        })}</div>
        <div className="medalbar"><b>{fmt(life)} XP</b><Bar value={medal.progress} tone="gold" label="Progress to next medal" /><span>{medal.next ? `${fmt(medal.toNext)} to ${MEDALS[medal.level + 1]}` : 'Every medal reached'}</span></div>
      </section>
      <Card title="XP over time" facts={[['This week', fmt(total(mondayOf(today)))], ['This month', fmt(total(monthOf(today) + '-01'))], ['This period', fmt(data.reduce((n, d) => n + d.earned, 0))], ['Lifetime', fmt(life)]]}
        head={['Date', 'Earned', 'Lifetime']} rows={data.filter(d => d.earned).reverse().map(d => [nice(d.date), d.earned, fmt(d.value)])}>
        <Chart label={`Lifetime XP, now ${life}`} h={240}>
          <AreaChart data={data} margin={{ left: 0, right: 8, top: 6 }}>{grid}<XAxis dataKey="date" tickFormatter={tickDate(dates.length)} minTickGap={28} {...axis} /><YAxis width={48} domain={[0, 'auto']} tickFormatter={x => (x >= 1000 ? `${fmt(x / 1000, 1)}k` : x)} {...axis} />
            <Tooltip cursor={{ stroke: 'var(--muted)' }} content={<Tip weekly={false} show={p => <><b>{fmt(p.value!)} XP</b><span>+{p.earned as number} that day</span></>} />} />
            {lines.map(l => <ReferenceLine key={l.i} y={l.t} stroke="var(--gold)" strokeOpacity={0.6} strokeDasharray="4 4" label={{ value: MEDALS[l.i], position: 'insideTopLeft', fill: 'var(--muted)', fontSize: 12 }} />)}
            <Area dataKey="value" stroke="var(--gold)" strokeWidth={2} fill="var(--gold)" fillOpacity={0.12} dot={false} activeDot={{ r: 5 }} isAnimationActive={false} />
          </AreaChart></Chart>
      </Card>
      <Card title="XP each day">
        <Chart label="XP earned each day" h={240}>
          <BarChart data={data} margin={{ left: 0, right: 4, top: 6 }} barCategoryGap={dates.length > 60 ? 1 : '18%'}>{grid}<XAxis dataKey="date" tickFormatter={tickDate(dates.length)} minTickGap={28} {...axis} /><YAxis width={48} allowDecimals={false} {...axis} />
            <Tooltip cursor={{ fill: 'var(--hover)' }} content={<Tip weekly={false} show={p => <b>{p.earned as number} XP</b>} />} /><RBar dataKey="earned" fill="var(--gold)" radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false} /></BarChart></Chart>
      </Card>
      <Card title="Streak" facts={[['Current', `${streak.current} days`], ['Longest', `${streak.longest} days`], ['Total days at target', streak.total], ['Days recorded', store.trackedDays().length]]}
        note={`A day counts at ${s.streak_threshold}% or more. ${s.grace_days ? `Each week forgives ${s.grace_days} missed ${s.grace_days === 1 ? 'day' : 'days'}.` : 'No grace days are set.'} A broken streak never removes XP, medals or badges.`}>{null}</Card>
      <Card title="Badges">
        <ul className="badges">{BADGES.map(b => {
          const got = store.get('earned_achievements', b.key)
          return <li key={b.key} className={got ? 'got' : ''}><span className="seal"><Icon name={b.icon} size={20} /></span><span><b>{b.name}</b><small>{b.rule(s.badges[b.key])}</small>{got && <small className="gold">{nice(got.earned_on)}</small>}</span></li>
        })}</ul>
      </Card>
    </div>
  )
}

/* --------------------------------------------------------------- health */

function Health({ dates }: Props) {
  const l = store.settings.water_unit === 'L'
  const custom = store.all('habits').filter(h => h.kind === 'number' && !h.builtin)
  return (
    <div className="cards">
      <Measure id="h_steps" dates={dates} unit="" kind="bar" /><Measure id="h_sleep" dates={dates} digits={1} unit=" h" kind="bar" />
      <Measure id="h_calories" dates={dates} unit=" kcal" kind="line" /><Measure id="h_protein" dates={dates} unit=" g" kind="line" />
      <Measure id="h_water" dates={dates} scale={l ? 1000 : 1} digits={l ? 1 : 0} unit={l ? ' L' : ' ml'} kind="bar" />
      {custom.map(h => <Measure key={h.id} id={h.id} dates={dates} digits={2} unit={h.unit ? ' ' + h.unit : ''} kind="bar" />)}
    </div>
  )
}

/* --------------------------------------------------------------- prayer */

function Prayer({ dates, today }: Props) {
  const first = store.trackedDays()[0].date
  const rate = (days: ISODate[], key?: string) => {
    const d = days.filter(x => x >= first && x <= today)
    const keys = key ? PRAYERS.filter(p => p.key === key) : PRAYERS
    const done = d.reduce((n, x) => n + keys.filter(k => store.day(x).prayers.get(k.key)).length, 0)
    return { done, total: d.length * keys.length, pct: d.length ? done / (d.length * keys.length) : null }
  }
  const [by, setBy] = useState<'week' | 'month'>('week')
  const periods = by === 'week'
    ? Array.from({ length: 8 }, (_, i) => { const m = addDays(mondayOf(today), -7 * i); return { label: i ? text(m, { day: 'numeric', month: 'short' }) : 'This week', days: dateRange(m, addDays(m, 6)) } })
    : Array.from({ length: 6 }, (_, i) => { const m = addMonths(monthOf(today), -i); return { label: i ? text(m + '-01', { month: 'short', year: '2-digit' }) : 'This month', days: daysInMonth(m) } })
  const shown = periods.filter(p => rate(p.days).total)
  const all = rate(dates)
  const tah = dates.filter(d => store.day(d).prayers.get('tahajjud')).length
  const last = dates.filter(d => d >= first && d <= today).slice(-35)
  return (
    <div className="cards">
      <Card title="Each prayer" facts={[['Recorded', `${all.done} of ${all.total}`], ['Consistency', all.pct == null ? '–' : `${Math.round(all.pct * 100)}%`], ['Tahajjud', `${tah} ${tah === 1 ? 'night' : 'nights'}`]]} note="A private record for your own reflection. It has no points and is never part of your score.">
        <ul className="hbars">{PRAYERS.map(p => { const r = rate(dates, p.key); return <li key={p.key}><span className="grow">{p.name}</span><small>{r.done} of {r.total}</small><b>{r.pct == null ? '–' : `${Math.round(r.pct * 100)}%`}</b><Bar value={r.pct ?? 0} tone="plain" /></li> })}</ul>
      </Card>
      <Card title="Day by day" note={`Your last ${last.length} days in this period, newest on the right.`}>
        <div className="prayergrid" role="img" aria-label={`Prayers recorded over the last ${last.length} days`}>{PRAYERS.map(p => <div key={p.key}><small>{p.name}</small>{last.map(d => <i key={d} title={`${p.name}, ${nice(d)}: ${store.day(d).prayers.get(p.key) ? 'recorded' : 'not recorded'}`} className={store.day(d).prayers.get(p.key) ? 'on' : ''} />)}</div>)}</div>
      </Card>
      <div className="wide"><Card title="Compare periods">
        <Choice label="Compare by" value={by} options={[{ value: 'week', label: 'Weeks' }, { value: 'month', label: 'Months' }]} onChange={setBy} />
        <div className="scroll"><table className="heatt"><thead><tr><th />{PRAYERS.map(p => <th key={p.key}>{p.name}</th>)}<th>All</th></tr></thead><tbody>
          {shown.map(p => <tr key={p.label}><th>{p.label}</th>{[...PRAYERS.map(x => x.key as string | undefined), undefined].map((k, i) => { const r = rate(p.days, k); return <td key={i}><span style={{ background: `color-mix(in srgb, var(--silver) ${Math.round((r.pct ?? 0) * 42)}%, transparent)` }}>{Math.round((r.pct ?? 0) * 100)}%</span></td> })}</tr>)}
        </tbody></table></div>
      </Card></div>
    </div>
  )
}

/* --------------------------------------------------------------- habits */

function Habits({ dates, today }: Props) {
  const [gone, setGone] = useState(false)
  const first = store.trackedDays()[0].date
  const seen = new Map<string, { item: PlanItem; due: number; done: number }>()
  for (const d of dates) {
    const s = store.summary(d)
    if (!s.tracked) continue
    for (const item of store.day(d).plan ?? []) {
      const r = seen.get(item.id) ?? { item, due: 0, done: 0 }
      r.item = item; r.due++
      if (s.lines.find(l => l.id === item.id)?.done) r.done++
      seen.set(item.id, r)
    }
  }
  const rows = [...seen.values()].map(r => {
    const h = store.get('habits', r.item.id)
    const weekly = r.item.frequency === 'weekly'
    const target = weekly ? Math.max(1, Math.round((r.due / 7) * r.item.times_per_week)) : r.due
    const mark = (d: ISODate): Mark => {
      const p = store.day(d).plan?.find(x => x.id === r.item.id)
      if (!p) return h && !h.weekdays.includes(weekday(d)) ? 'skip' : 'miss'
      return store.summary(d).lines.find(l => l.id === p.id)?.done ? 'hit' : 'miss'
    }
    const streak = !h?.streak ? null : weekly
      ? { ...weeklyStreak(store.all('habit_entries').filter(e => e.habit_id === h.id && e.done && e.date <= today).map(e => e.date), today, h.times_per_week), unit: 'weeks' }
      : { ...streakOf(first, today, store.settings.grace_days, mark), unit: 'days' }
    return { ...r, live: !!h?.active, name: h?.name ?? r.item.name, weekly, target, pct: Math.min(1, r.done / target), streak }
  }).sort((a, b) => b.pct - a.pct)
  const live = rows.filter(r => r.live), old = rows.filter(r => !r.live)
  const list = (x: typeof rows) => <ul className="hbars two">{x.map(r => (
    <li key={r.item.id}><span className="ico"><Icon name={r.item.icon} size={16} /></span><span className="grow">{r.name}{r.streak && <small> {r.streak.current} {r.streak.current === 1 ? r.streak.unit.slice(0, -1) : r.streak.unit} running, best {r.streak.longest}</small>}</span><small>{r.done} of {r.target}</small><b>{Math.round(r.pct * 100)}%</b><Bar value={r.pct} /></li>
  ))}</ul>
  return (
    <div className="cards"><div className="wide">
      <Card title="How often each habit was done" note="Counted over days with something recorded. Weekly habits are measured against their weekly target. Turn on a streak for any habit in Settings.">
        {live.length ? list(live) : <p className="muted">No habits recorded in this period.</p>}
        {old.length > 0 && <><button className="link" aria-expanded={gone} onClick={() => setGone(!gone)}>{gone ? 'Hide' : 'Show'} {old.length} paused or deleted</button>{gone && list(old)}</>}
      </Card></div>
    </div>
  )
}

/* --------------------------------------------------------------- months */

function Months({ today }: Props) {
  const first = monthOf(store.trackedDays()[0].date)
  const months: string[] = []
  for (let m = monthOf(today); m >= first; m = addMonths(m, -1)) months.push(m)
  const rows = months.map(m => {
    const days = daysInMonth(m).filter(d => d <= today)
    const f = weekFigures(days)
    const s = days.map(d => store.summary(d)).filter(x => x.tracked)
    const lines = s.flatMap(x => x.lines.filter(l => l.counted && l.category !== SPIRITUAL && l.category !== 'priorities'))
    return { m, f, habits: lines.length ? lines.filter(l => l.done).length / lines.length : null }
  }).filter(r => r.f.days)
  const v = (n: number | null, dg = 0, u = '') => (n == null ? '–' : fmt(n, dg) + u)
  return (
    <div className="cards"><div className="wide">
      {rows.length > 1 && <Card title="Average completion by month"><Chart label="Average completion by month"><BarChart data={[...rows].reverse().map(r => ({ date: r.m + '-01', value: r.f.completion }))} margin={{ left: 0, right: 4, top: 6 }}>{grid}<XAxis dataKey="date" tickFormatter={d => text(d, { month: 'short', year: '2-digit' })} {...axis} /><YAxis width={48} domain={[0, 100]} tickFormatter={x => x + '%'} {...axis} />
        <Tooltip cursor={{ fill: 'var(--hover)' }} content={({ active, payload }) => active && payload?.[0] ? <div className="tip"><small>{monthName(monthOf(payload[0].payload.date))}</small><b>{Math.round(payload[0].payload.value)}%</b></div> : null} /><RBar dataKey="value" fill="var(--green)" radius={[3, 3, 0, 0]} maxBarSize={40} isAnimationActive={false} /></BarChart></Chart></Card>}
      <div className="monthlist">{rows.map(r => (
        <section key={r.m} className="panel pad card"><header><h2>{monthName(r.m)}</h2></header>
          <dl className="facts">{([['Average completion', v(r.f.completion, 0, '%')], ['Total XP', v(r.f.xp)], ['Active days', `${r.f.days} of ${daysBetween(r.m + '-01', r.m === monthOf(today) ? today : addDays(addMonths(r.m, 1) + '-01', -1)) + 1}`], ['Habits completed', r.habits == null ? '–' : `${Math.round(r.habits * 100)}%`], ['Average steps', v(r.f.steps)], ['Average calories', v(r.f.calories, 0, ' kcal')], ['Average protein', v(r.f.protein, 0, ' g')], ['Average sleep', v(r.f.sleep, 1, ' h')]] as const).map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>
        </section>
      ))}</div>
    </div></div>
  )
}
