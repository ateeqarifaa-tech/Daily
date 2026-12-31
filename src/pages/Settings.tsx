import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { deleteHabit, moveHabit, newHabitId, resetSettings, saveHabit, saveSettings, today } from '../data/actions'
import { inClaude } from '../data/claude'
import { calendarFile, canNotify, reminderText } from '../data/reminders'
import { session, setDeviceOnly } from '../data/session'
import { store } from '../data/store'
import { checkConfig, configIsBuiltIn, readConfig, saveConfig } from '../data/supabase'
import { exportCsv, exportJson, readBackup, restore, saveFile, type Backup } from '../data/transfer'
import { formatDate, isTimeZone, type DateFormat } from '../lib/dates'
import { BADGES, blankHabit, CALORIE_FLOOR, LIMITS, PRIORITIES, SPIRITUAL } from '../lib/defaults'
import { QUOTE_KINDS } from '../lib/quotes'
import { MEDALS } from '../lib/engine'
import type { Habit, Reminder, SettingsData } from '../lib/types'
import { useRemembered, useStore, useSync } from '../ui/hooks'
import { Icon, IconPicker } from '../ui/icons'
import { Choice, Confirm, fmt, NumberBox, Sheet, Switch, TextBox } from '../ui/kit'

const PARTS = [
  ['habits', 'Habits'], ['targets', 'Targets'], ['scoring', 'Scoring and categories'], ['game', 'XP, medals and streaks'],
  ['look', 'Appearance'], ['profile', 'Profile and dates'], ['reminders', 'Reminders'], ['account', 'Sync and account'], ['data', 'Your data'],
] as const
type Part = (typeof PARTS)[number][0]

export function Settings() {
  useStore()
  const [part, setPart] = useRemembered<Part>('part', 'habits')
  const s = store.settings
  return (
    <div className="page">
      <h1>Settings</h1>
      <div className="settings">
        <Choice label="Settings section" value={part} options={PARTS.map(([value, label]) => ({ value, label }))} onChange={setPart} />
        <div className="part" key={part}>
          {part === 'habits' && <Habits />}
          {part === 'targets' && <Targets />}
          {part === 'scoring' && <Scoring s={s} />}
          {part === 'game' && <Game s={s} />}
          {part === 'look' && <Look s={s} />}
          {part === 'profile' && <Profile s={s} />}
          {part === 'reminders' && <Reminders s={s} />}
          {part === 'account' && <Account />}
          {part === 'data' && <Data />}
        </div>
      </div>
    </div>
  )
}
const Panel = ({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) => (
  <section className="setpanel"><h2>{title}</h2>{note && <p className="muted">{note}</p>}<div className="panel">{children}</div></section>
)
const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="line"><span className="grow"><b>{label}</b>{hint && <small>{hint}</small>}</span>{children}</div>
)

/* --------------------------------------------------------------- habits */

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
function schedule(h: Habit) {
  if (h.frequency === 'weekly') return h.times_per_week === 1 ? 'Once a week' : `${h.times_per_week} times a week`
  if (h.weekdays.length === 7) return 'Every day'
  if (h.weekdays.join() === '1,2,3,4,5') return 'Weekdays'
  return h.weekdays.length ? h.weekdays.map(d => DAYS[d - 1]).join(', ') : 'No days chosen'
}
function Habits() {
  const [edit, setEdit] = useState<Habit | null>(null)
  const cats = store.settings.categories.filter(c => !c.deleted && c.id !== PRIORITIES)
  const all = store.all('habits').sort((a, b) => a.sort - b.sort)
  const add = (category: string) => setEdit(blankHabit(newHabitId(), { category, icon: 'Star', xp: category === SPIRITUAL ? 0 : 10, optional: category === SPIRITUAL, sort: Math.max(0, ...all.map(h => h.sort)) + 10 }))
  return (
    <>
      <p className="muted lead">Changes apply from today. Days that have already passed keep the checklist they had.</p>
      {cats.map(c => {
        const list = all.filter(h => h.category === c.id)
        return (
          <Panel key={c.id} title={c.name}>
            {c.id === SPIRITUAL && <p className="line muted">The five daily prayers are always on your list. Tahajjud can be hidden under Scoring and categories.</p>}
            {list.map((h, i) => (
              <div className={h.active ? 'line habit' : 'line habit off'} key={h.id}>
                <button className="grow" onClick={() => setEdit(h)} aria-label={`Edit ${h.name}`}><span className="ico"><Icon name={h.icon} /></span><span className="grow"><b>{h.name}</b><small>{h.active ? schedule(h) : 'Paused'}{h.optional ? ', optional' : ''}{h.xp ? `, ${h.xp} XP` : ''}</small></span></button>
                <button className="icon-btn" aria-label={`Move ${h.name} up`} disabled={!i} onClick={() => moveHabit(h.id, -1)}><ArrowUp size={18} /></button>
                <button className="icon-btn" aria-label={`Move ${h.name} down`} disabled={i === list.length - 1} onClick={() => moveHabit(h.id, 1)}><ArrowDown size={18} /></button>
              </div>
            ))}
            <button className="line addline" onClick={() => add(c.id)}><Plus size={16} />Add a habit</button>
          </Panel>
        )
      })}
      {edit && <HabitEditor start={edit} isNew={!store.get('habits', edit.id)} onClose={() => setEdit(null)} />}
    </>
  )
}

function HabitEditor({ start, isNew, onClose }: { start: Habit; isNew: boolean; onClose: () => void }) {
  const [h, setH] = useState(start)
  const live = useRef(start)
  const [ask, setAsk] = useState(false)
  const [error, setError] = useState('')
  const set = (p: Partial<Habit>) => { live.current = { ...live.current, ...p }; setH(live.current); setError('') }
  const spiritual = h.category === SPIRITUAL
  const cal = h.builtin === 'calories'
  const locked = !!h.builtin
  const lim = (h.builtin && LIMITS[h.builtin]) || { max: 1_000_000, decimals: 2 }
  const save = () => {
    // iPhones can leave a number box focused when a button is tapped; finish it before reading the form.
    ;(document.activeElement as HTMLElement | null)?.blur()
    const h = live.current
    const name = h.name.trim()
    if (!name) return setError('Give the habit a name.')
    if (h.frequency === 'daily' && !h.weekdays.length) return setError('Choose at least one day.')
    if (h.kind === 'number' && h.target_mode !== 'log') {
      if (!h.target) return setError('Enter a target above zero, or choose “Just record it”.')
      if (h.target_mode === 'range' && (h.target_high ?? 0) < h.target) return setError('The top of the range must be at least the bottom.')
      if (cal && h.target < CALORIE_FLOOR) return setError(`Ranges start at ${fmt(CALORIE_FLOOR)} kcal or more. For a lower figure set by a clinician, choose “Just record it”.`)
    }
    const { updated_at: _u, deleted: _d, ...rest } = h
    saveHabit({ ...rest, name, target_high: h.target_mode === 'range' ? h.target_high : null })
    onClose()
  }
  if (ask) return (
    <Confirm title={`Delete ${h.name}?`} action="Delete habit" onNo={() => setAsk(false)} onYes={() => { deleteHabit(h.id); onClose() }}>
      <p>It will stop appearing from today. Everything you have already recorded for it stays in History and Progress.</p>
      <p>If you might come back to it, pause it instead.</p>
    </Confirm>
  )
  return (
    <Sheet title={isNew ? 'New habit' : 'Edit habit'} onClose={onClose} footer={<>
      {!isNew && <button className="btn danger-text" onClick={() => setAsk(true)}><Trash2 size={16} />Delete</button>}
      <span className="grow" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save habit</button></>}>
      <div className="form">
        {error && <p className="err" role="alert">{error}</p>}
        <label>Name<input autoFocus={isNew} value={h.name} maxLength={120} onChange={e => set({ name: e.target.value })} /></label>
        <label>Description, if you want one<input value={h.description} maxLength={1000} onChange={e => set({ description: e.target.value })} /></label>
        <label>Category<select value={h.category} onChange={e => set({ category: e.target.value, ...(e.target.value === SPIRITUAL ? { xp: 0 } : {}) })}>
          {store.settings.categories.filter(c => !c.deleted && c.id !== PRIORITIES).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        {!locked && <fieldset><legend>How you track it</legend>
          <Choice label="How you track it" value={h.kind} options={[{ value: 'check', label: 'Tick it off' }, { value: 'number', label: 'Enter a number' }]} onChange={kind => set({ kind: kind as Habit['kind'] })} /></fieldset>}
        {h.kind === 'number' && <>
          {!locked && <label>Unit<input value={h.unit} maxLength={20} placeholder="pages, minutes, km" onChange={e => set({ unit: e.target.value })} /></label>}
          <fieldset><legend>It’s done when</legend>
            <Choice label="It’s done when" value={h.target_mode} onChange={target_mode => set({ target_mode })}
              options={cal ? [{ value: 'range', label: 'I land in a range' }, { value: 'log', label: 'Just record it' }] : [{ value: 'min', label: 'I reach a target' }, { value: 'max', label: 'I stay under a limit' }, { value: 'range', label: 'I land in a range' }, { value: 'log', label: 'Just record it' }]} />
            {cal && <small>Eating less is never scored as better. You are either in your range or you aren’t.</small>}
          </fieldset>
          {h.target_mode !== 'log' && <div className="pair">
            <label>{h.target_mode === 'range' ? 'From' : 'Target'}<NumberBox label="Target" value={h.target} unit={h.unit} max={lim.max} decimals={lim.decimals} onSave={target => set({ target })} /></label>
            {h.target_mode === 'range' && <label>To<NumberBox label="Top of range" value={h.target_high} unit={h.unit} max={lim.max} decimals={lim.decimals} onSave={target_high => set({ target_high })} /></label>}
          </div>}
        </>}
        {h.kind !== 'auto' && <fieldset><legend>How often</legend>
          <Choice label="How often" value={h.frequency} options={[{ value: 'daily', label: 'On set days' }, { value: 'weekly', label: 'Times a week' }]} onChange={frequency => set({ frequency })} />
          {h.frequency === 'daily'
            ? <div className="days">{DAYS.map((d, i) => <button type="button" key={d} role="checkbox" aria-checked={h.weekdays.includes(i + 1)} onClick={() => set({ weekdays: h.weekdays.includes(i + 1) ? h.weekdays.filter(x => x !== i + 1) : [...h.weekdays, i + 1].sort() })}>{d}</button>)}</div>
            : <Choice label="Times a week" value={h.times_per_week} options={[1, 2, 3, 4, 5, 6, 7].map(n => ({ value: n, label: String(n) }))} onChange={times_per_week => set({ times_per_week })} />}
          {h.frequency === 'weekly' && <small>It appears every day, but only counts on days you do it.</small>}
        </fieldset>}
        {spiritual ? <p className="muted">Spiritual habits don’t earn XP and aren’t part of your score.</p>
          : <label>XP when completed<NumberBox label="XP when completed" value={h.xp} max={1000} required onSave={xp => set({ xp: xp ?? 0 })} /></label>}
        <div className="panel">
          {h.kind !== 'auto' && <Switch label="Optional" hint="Skipping it never lowers your percentage" on={h.optional} onChange={optional => set({ optional })} />}
          {h.kind === 'check' && !locked && <Switch label="Also record minutes" on={h.minutes} onChange={minutes => set({ minutes })} />}
          <Switch label="Track a streak" hint="Shown under Progress, Habits" on={h.streak} onChange={streak => set({ streak })} />
          <Switch label="Active" hint="Paused habits leave your checklist and keep their history" on={h.active} onChange={active => set({ active })} />
        </div>
        <fieldset><legend>Icon</legend><IconPicker value={h.icon} onChange={icon => set({ icon })} /></fieldset>
      </div>
    </Sheet>
  )
}

/* -------------------------------------------------------------- targets */

function Targets() {
  const s = store.settings
  const h = (b: string) => store.get('habits', 'h_' + b)
  const put = (x: Habit, p: Partial<Habit>) => { const { updated_at: _u, deleted: _d, ...rest } = { ...x, ...p }; saveHabit(rest) }
  const cal = h('calories'), water = h('water'), work = h('workout')
  const litres = s.water_unit === 'L'
  const simple = (b: 'steps' | 'protein' | 'sleep', label: string, unit: string) => {
    const x = h(b)
    return x && <Field label={label}><NumberBox label={`${label} target`} required min={b === 'sleep' ? 1 : 1} value={x.target} unit={unit} max={LIMITS[b]!.max} decimals={LIMITS[b]!.decimals} onSave={target => put(x, { target })} /></Field>
  }
  return (
    <Panel title="Daily targets" note="A new target counts from today. Earlier days are still judged by the target they had.">
      {simple('steps', 'Steps', 'steps')}
      {cal && (cal.target_mode === 'range' ? <>
        <Field label="Calories, from" hint="A range, so eating less is never treated as better"><NumberBox label="Calorie range, from" required min={CALORIE_FLOOR} value={cal.target} unit="kcal" max={cal.target_high ?? 20000} onSave={target => put(cal, { target })} /></Field>
        <Field label="Calories, to"><NumberBox label="Calorie range, to" required min={cal.target ?? CALORIE_FLOOR} value={cal.target_high} unit="kcal" max={20000} onSave={target_high => put(cal, { target_high })} /></Field></>
        : <Field label="Calories" hint="Recorded only. Edit the habit to score it against a range"><span /></Field>)}
      {simple('protein', 'Protein', 'g')}
      {water && <Field label="Water"><NumberBox label="Water target" required min={litres ? 0.1 : 100} value={(water.target ?? 0) / (litres ? 1000 : 1)} unit={s.water_unit} max={litres ? 20 : 20000} decimals={litres ? 2 : 0} onSave={v => put(water, { target: Math.round((v ?? 0) * (litres ? 1000 : 1)) })} /></Field>}
      <Field label="Measure water in"><Choice label="Water unit" value={s.water_unit} options={[{ value: 'L', label: 'Litres' }, { value: 'ml', label: 'Millilitres' }]} onChange={water_unit => saveSettings({ water_unit })} /></Field>
      {simple('sleep', 'Sleep', 'h')}
      {work && <Field label="Workouts" hint="Each week"><Choice label="Workouts a week" value={work.times_per_week} options={[1, 2, 3, 4, 5, 6, 7].map(n => ({ value: n, label: String(n) }))} onChange={times_per_week => put(work, { times_per_week, frequency: 'weekly' })} /></Field>}
    </Panel>
  )
}

/* -------------------------------------------------------------- scoring */

function Scoring({ s }: { s: SettingsData }) {
  const [drop, setDrop] = useState<string | null>(null)
  const [name, setName] = useState('')
  const live = s.categories.filter(c => !c.deleted)
  const patch = (id: string, p: Partial<SettingsData['categories'][number]>) => saveSettings({ categories: s.categories.map(c => (c.id === id ? { ...c, ...p } : c)) })
  const move = (id: string, dir: number) => {
    const l = [...s.categories], order = live.map(c => c.id), to = order[order.indexOf(id) + dir]
    const a = l.findIndex(c => c.id === id), b = l.findIndex(c => c.id === to)
    if (b < 0) return
    ;[l[a], l[b]] = [l[b], l[a]]
    saveSettings({ categories: l })
  }
  const add = () => {
    if (!name.trim()) return
    saveSettings({ categories: [...s.categories, { id: newHabitId(), name: name.trim(), icon: 'Star', builtin: false }] })
    setName('')
  }
  return (
    <>
      <Panel title="Categories" note="Rename, reorder or add your own.">
        {live.map((c, i) => (
          <div className="line cat" key={c.id}>
            <span className="grow"><TextBox hideLabel label={`Name of ${c.name}`} max={60} value={c.name} onSave={v => v.trim() && patch(c.id, { name: v.trim() })} /></span>
            <button className="icon-btn" aria-label={`Move ${c.name} up`} disabled={!i} onClick={() => move(c.id, -1)}><ArrowUp size={18} /></button>
            <button className="icon-btn" aria-label={`Move ${c.name} down`} disabled={i === live.length - 1} onClick={() => move(c.id, 1)}><ArrowDown size={18} /></button>
            {!c.builtin && <button className="icon-btn" aria-label={`Delete ${c.name}`} onClick={() => setDrop(c.id)}><Trash2 size={18} /></button>}
          </div>
        ))}
        <form className="line" onSubmit={e => { e.preventDefault(); add() }}><input className="grow" aria-label="New category name" placeholder="New category" maxLength={60} value={name} onChange={e => setName(e.target.value)} /><button className="btn" disabled={!name.trim()}>Add category</button></form>
      </Panel>
      <Panel title="Counted in your daily percentage" note="Turning one off changes how every day is displayed. It doesn’t alter what you recorded.">
        <p className="line muted">Spiritual is always kept separate.</p>
        {live.filter(c => c.id !== SPIRITUAL).map(c => <Switch key={c.id} label={c.name} on={!s.excluded.includes(c.id)} onChange={on => saveSettings({ excluded: on ? s.excluded.filter(x => x !== c.id) : [...s.excluded, c.id] })} />)}
      </Panel>
      <Panel title="On your daily page">
        <Switch label="Daily quote" hint="A new one each day, with a button for another" on={s.show_quote} onChange={show_quote => saveSettings({ show_quote })} />
        {s.show_quote && <div className="line quotekinds">
          <span>Choose quotes from</span>
          <div className="choice" role="group" aria-label="Choose quotes from">{QUOTE_KINDS.map(([k, name]) => {
            const on = !s.quotes_off.includes(k)
            return <button key={k} type="button" role="checkbox" aria-checked={on} disabled={on && s.quotes_off.length >= QUOTE_KINDS.length - 1} onClick={() => saveSettings({ quotes_off: on ? [...s.quotes_off, k] : s.quotes_off.filter(x => x !== k) })}>{name}</button>
          })}</div>
        </div>}
        <Switch label="Tahajjud" hint="An optional extra beside the five prayers" on={s.show_tahajjud} onChange={show_tahajjud => saveSettings({ show_tahajjud })} />
        <Switch label="Reflection" hint="Three questions and a notes box" on={s.show_journal} onChange={show_journal => saveSettings({ show_journal })} />
      </Panel>
      <WorkoutTypes s={s} />
      {drop && <Confirm title="Delete this category?" action="Delete category" onNo={() => setDrop(null)} onYes={() => {
        for (const h of store.all('habits').filter(x => x.category === drop)) { const { updated_at: _u, deleted: _d, ...rest } = h; saveHabit({ ...rest, category: 'development' }) }
        patch(drop, { deleted: true }); setDrop(null)
      }}><p>Its habits move to Personal development. Past days keep showing them where they were.</p></Confirm>}
    </>
  )
}
function WorkoutTypes({ s }: { s: SettingsData }) {
  const [t, setT] = useState('')
  return (
    <Panel title="Workout types">
      {s.workout_types.map((w, i) => (
        <div className="line cat" key={w}><span className="grow"><TextBox hideLabel label={`Workout type ${i + 1}`} max={40} value={w} onSave={v => v.trim() && !s.workout_types.includes(v.trim()) && saveSettings({ workout_types: s.workout_types.map(x => (x === w ? v.trim() : x)) })} /></span>
          <button className="icon-btn" aria-label={`Delete ${w}`} onClick={() => saveSettings({ workout_types: s.workout_types.filter(x => x !== w) })}><Trash2 size={18} /></button></div>
      ))}
      <form className="line" onSubmit={e => { e.preventDefault(); const v = t.trim(); if (v && !s.workout_types.includes(v)) saveSettings({ workout_types: [...s.workout_types, v] }); setT('') }}><input className="grow" aria-label="New workout type" placeholder="New type" maxLength={40} value={t} onChange={e => setT(e.target.value)} /><button className="btn" disabled={!t.trim()}>Add type</button></form>
    </Panel>
  )
}

/* ------------------------------------------------------------ XP and all */

function Game({ s }: { s: SettingsData }) {
  const list = store.all('habits').filter(h => h.active && h.category !== SPIRITUAL).sort((a, b) => a.sort - b.sort)
  return (
    <>
      <Panel title="XP for each habit" note="Earned once a day when the habit is complete. Entering a number earns nothing until it meets the target. New values count from today.">
        {list.map(h => <Field key={h.id} label={h.name}><NumberBox label={`XP for ${h.name}`} required value={h.xp} unit="XP" max={1000} onSave={xp => { const { updated_at: _u, deleted: _d, ...rest } = h; saveHabit({ ...rest, xp: xp ?? 0 }) }} /></Field>)}
      </Panel>
      <Panel title="Medals" note="Lifetime XP needed for each.">
        {MEDALS.map((m, i) => i === 0 ? <Field key={m} label={m}><span className="muted">From the start</span></Field>
          : <Field key={m} label={m}><NumberBox label={`XP for ${m}`} required min={s.medals[i - 1] + 1} max={i < 3 ? s.medals[i + 1] - 1 : 10_000_000} value={s.medals[i]} unit="XP" onSave={v => { const medals = [...s.medals] as SettingsData['medals']; medals[i] = v!; saveSettings({ medals }) }} /></Field>)}
        <button className="line addline" onClick={() => resetSettings(['medals'])}>Put the original medal levels back</button>
      </Panel>
      <Panel title="Streaks">
        <Field label="A day counts from" hint="Completion needed to keep the streak"><NumberBox label="Streak threshold" required min={1} max={100} value={s.streak_threshold} unit="%" onSave={v => saveSettings({ streak_threshold: v! })} /></Field>
        <Field label="Grace days" hint="Missed days forgiven each week"><Choice label="Grace days" value={s.grace_days} options={[0, 1, 2, 3].map(n => ({ value: n, label: String(n) }))} onChange={grace_days => saveSettings({ grace_days })} /></Field>
      </Panel>
      <Panel title="Badges" note="Change what each one takes.">
        {BADGES.map(b => <Field key={b.key} label={b.name} hint={b.rule(s.badges[b.key])}><NumberBox label={`Requirement for ${b.name}`} required min={1} max={100000} value={s.badges[b.key]} onSave={v => saveSettings({ badges: { ...s.badges, [b.key]: v! } })} /></Field>)}
        <button className="line addline" onClick={() => resetSettings(['badges'])}>Put the original badge rules back</button>
      </Panel>
    </>
  )
}
function Look({ s }: { s: SettingsData }) {
  return (
    <Panel title="Appearance">
      <Field label="Theme"><Choice label="Theme" value={s.theme} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'Match device' }]} onChange={theme => saveSettings({ theme })} /></Field>
      <Field label="Accent" hint="Gold stays the colour of XP and medals, green of completion"><Choice label="Accent" value={s.accent} options={[{ value: 'gold', label: 'Gold' }, { value: 'silver', label: 'Silver' }, { value: 'emerald', label: 'Emerald' }, { value: 'blue', label: 'Blue' }]} onChange={accent => saveSettings({ accent })} /></Field>
    </Panel>
  )
}
function Profile({ s }: { s: SettingsData }) {
  const zones = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? ['Europe/London', 'UTC']
  return (
    <>
      <Panel title="Profile">
        <Field label="Name"><TextBox hideLabel label="Name" max={40} value={s.display_name} placeholder="Used in your greeting" onSave={v => saveSettings({ display_name: v.trim() })} /></Field>
        <div className="pad"><b>Profile icon</b><IconPicker value={s.avatar} onChange={avatar => saveSettings({ avatar })} /></div>
      </Panel>
      <Panel title="Dates" note="Your day turns over at midnight in this time zone. Changing it never moves anything you’ve already recorded.">
        <Field label="Time zone"><select aria-label="Time zone" value={s.timezone} onChange={e => isTimeZone(e.target.value) && saveSettings({ timezone: e.target.value })}>{(zones.includes(s.timezone) ? zones : [s.timezone, ...zones]).map(z => <option key={z}>{z}</option>)}</select></Field>
        <Field label="Date format"><select aria-label="Date format" value={s.date_format} onChange={e => saveSettings({ date_format: e.target.value as DateFormat })}>{(['long', 'dmy', 'mdy', 'ymd'] as const).map(f => <option key={f} value={f}>{formatDate(today(), f)}</option>)}</select></Field>
      </Panel>
    </>
  )
}

/* ------------------------------------------------------------ reminders */

function Reminders({ s }: { s: SettingsData }) {
  const [msg, setMsg] = useState('')
  const [perm, setPerm] = useState(canNotify() ? Notification.permission : 'unsupported')
  const patch = (id: string, p: Partial<Reminder>) => saveSettings({ reminders: s.reminders.map(r => (r.id === id ? { ...r, ...p } : r)) })
  const habits = store.all('habits').filter(h => h.active && !s.reminders.some(r => r.habit_id === h.id)).sort((a, b) => a.sort - b.sort)
  const on = s.reminders.some(r => r.on)
  return (
    <>
      <Panel title="Reminders">
        {s.reminders.map(r => (
          <div className="line rem" key={r.id}>
            <span className="grow"><b>{reminderText(r)}</b></span>
            <input type="time" aria-label={`Time for: ${reminderText(r)}`} value={r.time} onChange={e => e.target.value && patch(r.id, { time: e.target.value })} />
            <button className="bareswitch" role="switch" aria-checked={r.on} aria-label={reminderText(r)} onClick={() => patch(r.id, { on: !r.on })}><span className="switch" /></button>
            {r.kind === 'habit' && <button className="icon-btn" aria-label={`Remove reminder for ${reminderText(r)}`} onClick={() => saveSettings({ reminders: s.reminders.filter(x => x.id !== r.id) })}><Trash2 size={18} /></button>}
          </div>
        ))}
        <div className="line"><select aria-label="Add a reminder for a habit" value="" onChange={e => e.target.value && saveSettings({ reminders: [...s.reminders, { id: 'r_' + e.target.value, kind: 'habit', habit_id: e.target.value, time: '19:00', on: true }] })}><option value="">Add a reminder for a habit</option>{habits.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}</select></div>
      </Panel>
      <Panel title="On your phone" note="This is the reliable way on iPhone. It adds the reminders you’ve switched on to your calendar as daily alerts, and they arrive even when DAILY. is closed. If you change a time, delete the old calendar events and add them again.">
        <div className="line"><button className="btn primary" disabled={!on} onClick={async () => setMsg((await saveFile('daily-reminders.ics', calendarFile(), 'text/calendar')) ? 'Saved. Open the file and choose Add All.' : 'That wasn’t saved.')}>Add to my calendar</button>{!on && <small>Switch on a reminder first</small>}</div>
        {msg && <p className="line" role="status">{msg}</p>}
      </Panel>
      {perm !== 'unsupported' && <Panel title="From the app" note="Notifications appear only while DAILY. is open or in a background tab. Phones pause closed web apps, so use the calendar there.">
        <div className="line">{perm === 'granted' ? <span>Notifications are on.</span> : perm === 'denied' ? <span>Notifications are blocked. Allow them for this site in your browser’s settings.</span>
          : <button className="btn" onClick={async () => setPerm(await Notification.requestPermission())}>Allow notifications</button>}</div>
      </Panel>}
    </>
  )
}

/* -------------------------------------------------------------- account */

function Account() {
  const sync = useSync()
  const cfg = readConfig()
  const [url, setUrl] = useState(''), [key, setKey] = useState(''), [err, setErr] = useState('')
  const [out, setOut] = useState(false)
  const said = { off: '', syncing: 'Syncing', synced: `Up to date${sync.lastAt ? `, checked at ${new Date(sync.lastAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}`, waiting: 'Saved here, sending shortly', offline: 'Offline. Changes are saved here and will be sent when you reconnect', error: `Couldn’t sync: ${sync.error}` }[sync.state]
  if (sync.on) return (
    <Panel title="Sync">
      <Field label={sync.via} hint={said}><button className="btn" onClick={() => void sync.now()}>Sync now</button></Field>
      {session.user && <div className="line"><button className="btn" onClick={() => (store.pendingCount ? setOut(true) : void session.signOut())}>Sign out</button></div>}
      {out && <Confirm title="Sign out with changes not sent?" action="Sign out anyway" onNo={() => setOut(false)} onYes={() => { setOut(false); void session.signOut() }}><p>{store.pendingCount} changes haven’t reached your account yet. They’ll stay on this device and be sent next time you sign in here.</p></Confirm>}
    </Panel>
  )
  if (inClaude()) return <Panel title="Sync"><p className="line">Your entries are being kept in this browser only, because Claude’s storage isn’t answering. Reload the page to try again.</p></Panel>
  return (
    <>
      <Panel title="Sync" note="Right now your entries are kept on this device only.">
        {cfg ? <div className="line"><button className="btn primary" onClick={() => { setDeviceOnly(false); location.reload() }}>Sign in to sync</button></div>
          : <p className="line">To use DAILY. on both your iPhone and PC, connect a free Supabase database. The README has the steps. What you’ve already recorded here comes with you.</p>}
      </Panel>
      {!cfg && <Panel title="Connect your database">
        <form className="form pad" onSubmit={e => { e.preventDefault(); const c = { url: url.trim(), key: key.trim() }; const p = checkConfig(c); if (p) return setErr(p); saveConfig(c); setDeviceOnly(false); location.reload() }}>
          {err && <p className="err" role="alert">{err}</p>}
          <label>Project URL<input value={url} inputMode="url" autoCapitalize="none" autoCorrect="off" placeholder="https://abcd1234.supabase.co" onChange={e => { setUrl(e.target.value); setErr('') }} /></label>
          <label>Publishable (anon) key<input value={key} autoCapitalize="none" autoCorrect="off" onChange={e => { setKey(e.target.value); setErr('') }} /></label>
          <button className="btn primary">Connect</button>
        </form>
      </Panel>}
      {cfg && !configIsBuiltIn() && <button className="btn danger-text" onClick={() => { saveConfig(null); location.reload() }}>Disconnect this database</button>}
    </>
  )
}

/* ----------------------------------------------------------------- data */

function Data() {
  const file = useRef<HTMLInputElement>(null)
  const [backup, setBackup] = useState<Backup | null>(null)
  const [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const [wipe, setWipe] = useState(false), [word, setWord] = useState(''), [busy, setBusy] = useState(false)
  const sync = useSync()
  const days = store.trackedDays().length
  const save = async (name: string, data: string, type: string) => { setErr(''); setMsg((await saveFile(name, data, type)) ? `Saved ${name}` : 'That wasn’t saved.') }
  return (
    <>
      <Panel title="Export and backup" note={`${days} ${days === 1 ? 'day' : 'days'} recorded.`}>
        <Field label="Back up everything" hint="JSON. Can be restored here later"><button className="btn primary" onClick={() => save(`daily-backup-${today()}.json`, exportJson(), 'application/json')}>Save backup</button></Field>
        <Field label="Export for a spreadsheet" hint="CSV. One line per day"><button className="btn" onClick={() => save(`daily-${today()}.csv`, exportCsv(), 'text/csv')}>Save CSV</button></Field>
        <Field label="Restore a backup"><button className="btn" onClick={() => file.current?.click()}>Choose file</button></Field>
        <input ref={file} type="file" hidden accept=".json,application/json" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setMsg(''); try { setBackup(readBackup(await f.text())); setErr('') } catch (x) { setErr((x as Error).message) } }} />
        {msg && <p className="line" role="status">{msg}</p>}{err && <p className="line err" role="alert">{err}</p>}
      </Panel>
      <p className="muted">To clear a single day, open it in History and choose Clear this day.</p>
      <Panel title={session.user ? 'Delete account' : 'Delete everything'}><div className="line"><span className="grow">{session.user ? 'Removes your account and every record, on all devices.' : inClaude() ? 'Removes every record from your Claude account and this browser.' : 'Removes every record from this device.'}</span><button className="btn danger-text" onClick={() => setWipe(true)}>{session.user ? 'Delete account' : 'Delete everything'}</button></div></Panel>
      {backup && <Confirm title="Restore this backup?" action="Restore" onNo={() => setBackup(null)} onYes={() => { restore(backup); setBackup(null); setMsg('Backup restored.') }}>
        <p>It holds {backup.days} {backup.days === 1 ? 'day' : 'days'}{backup.exported_at && `, saved ${formatDate(backup.exported_at.slice(0, 10), store.settings.date_format)}`}. Anything in the file replaces what’s here for the same days, habits and settings. Everything else stays.</p>
      </Confirm>}
      {wipe && <Sheet title="This can’t be undone" onClose={() => { setWipe(false); setWord('') }} footer={<><button className="btn" onClick={() => { setWipe(false); setWord('') }}>Cancel</button><button className="btn danger" disabled={word.trim().toUpperCase() !== 'DELETE' || busy || (sync.on && sync.state === 'offline')} onClick={async () => { setBusy(true); try { await session.deleteEverything() } catch (x) { setErr(`Nothing was deleted: ${(x as Error).message}`); setWipe(false) } setBusy(false) }}>Delete for good</button></>}>
        <div className="form"><p>All {days} days, your habits, prayers, reflections, XP and settings will be removed{session.user ? ', along with your account' : ''}. Save a backup first if there’s any chance you’ll want them.</p>
          {sync.on && sync.state === 'offline' && <p className="err">Connect to the internet first, so the copy in the cloud is deleted too.</p>}
          <label>Type DELETE to confirm<input value={word} autoCapitalize="characters" autoComplete="off" onChange={e => setWord(e.target.value)} /></label></div>
      </Sheet>}
    </>
  )
}
