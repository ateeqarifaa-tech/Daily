import { Check, ChevronDown, X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useDraft, useRemembered } from './hooks'

export const fmt = (n: number, digits = 0) => n.toLocaleString('en-GB', { maximumFractionDigits: digits })

export function Tick({ on }: { on: boolean }) {
  return <span className={on ? 'tick on' : 'tick'} aria-hidden><Check size={15} strokeWidth={3} /></span>
}
export function Bar({ value, tone = 'green', label }: { value: number; tone?: 'green' | 'gold' | 'blue' | 'plain'; label?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100)
  return (
    <span className={`bar ${tone}`} role={label ? 'progressbar' : undefined} aria-label={label} aria-valuenow={label ? pct : undefined} aria-valuemin={label ? 0 : undefined} aria-valuemax={label ? 100 : undefined}>
      <i style={{ transform: `scaleX(${pct / 100})` }} />
    </span>
  )
}

export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    document.documentElement.classList.add('locked')
    return () => { document.documentElement.classList.remove('locked') }
  }, [])
  // Closes with its own buttons or Esc. A stray tap outside never throws away what you were doing.
  return createPortal(
    <dialog ref={ref} className="sheet" aria-labelledby={id} onCancel={e => { e.preventDefault(); onClose() }}>
      <header><h2 id={id}>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button></header>
      <div className="sheet-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>, document.body)
}
export function Confirm({ title, children, action, onYes, onNo, busy }: { title: string; children: ReactNode; action: string; onYes: () => void; onNo: () => void; busy?: boolean }) {
  return (
    <Sheet title={title} onClose={onNo} footer={<><button className="btn" onClick={onNo}>Cancel</button><button className="btn danger" disabled={busy} onClick={onYes}>{action}</button></>}>
      {children}
    </Sheet>
  )
}

/** Turn what was typed into a number, or say what is wrong with it. */
export function parseNumber(text: string, max: number, decimals: number, min = 0): { value: number | null } | { error: string } {
  const t = text.trim().replace(/[\s,](?=\d{3}(\D|$))/g, '').replace(',', '.')
  if (!t) return { value: null }
  if (!/^-?\d*\.?\d*$/.test(t) || !/\d/.test(t)) return { error: 'Use numbers only' }
  const n = Number(t)
  if (n < min) return { error: min > 0 ? `Use ${fmt(min, decimals)} or more` : 'Can’t be below zero' }
  if (n > max) return { error: `Use ${fmt(max, decimals)} or less` }
  return { value: Number(n.toFixed(decimals)) }
}
export function NumberBox({ id, label, value, onSave, max, decimals = 0, min = 0, unit, required }: {
  id?: string; label: string; value: number | null; onSave: (v: number | null) => void; max: number; decimals?: number; min?: number; unit?: string; required?: boolean
}) {
  const own = useId()
  const box = id ?? own
  const d = useDraft(value == null ? '' : fmt(value, decimals), t => {
    const r = parseNumber(t, max, decimals, min)
    if ('error' in r) return r.error
    if (r.value == null && required) return 'Enter a number'
    if (r.value !== value) onSave(r.value)
    return null
  }, 900)
  return (
    <span className="numbox">
      <span className={d.error ? 'field bad' : 'field'}>
        <input id={box} aria-label={label} aria-invalid={!!d.error} aria-describedby={d.error ? box + '-e' : undefined} inputMode={decimals ? 'decimal' : 'numeric'} autoComplete="off" placeholder="–"
          value={d.text} onChange={e => d.change(e.target.value)} onFocus={e => e.target.select()} onBlur={d.done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        {unit && <span aria-hidden>{unit}</span>}
      </span>
      {d.error && <small id={box + '-e'} className="err" role="alert">{d.error}</small>}
    </span>
  )
}
export function TextBox({ label, value, onSave, placeholder, area, max = 300, hideLabel, id }: {
  label: string; value: string; onSave: (v: string) => void; placeholder?: string; area?: boolean; max?: number; hideLabel?: boolean; id?: string
}) {
  const own = useId()
  const d = useDraft(value, v => { if (v !== value) onSave(v) })
  const p = { id: id ?? own, value: d.text, placeholder, maxLength: max, 'aria-label': hideLabel ? label : undefined, onBlur: d.done }
  return (
    <span className="textbox">
      {!hideLabel && <label htmlFor={id ?? own}>{label}</label>}
      {area ? <textarea rows={2} {...p} onChange={e => d.change(e.target.value)} /> : <input {...p} onChange={e => d.change(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />}
    </span>
  )
}
export function Switch({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className="line switchline" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className="grow"><b>{label}</b>{hint && <small>{hint}</small>}</span>
      <span className="switch" aria-hidden />
    </button>
  )
}
export function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // In a row that scrolls sideways, keep the chosen one in sight.
    const b = box.current, on = b?.querySelector<HTMLElement>('[aria-checked=true]')
    if (b && on && b.scrollWidth > b.clientWidth) b.scrollLeft = on.offsetLeft - b.offsetLeft - (b.clientWidth - on.offsetWidth) / 2
  }, [value])
  return (
    <div className="choice" role="radiogroup" aria-label={label} ref={box}>
      {options.map(o => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  )
}
/** A group of rows under a heading that folds away. Remembers whether it was open. */
export function Section({ id, title, icon, aside, children, startOpen = true }: { id: string; title: string; icon?: ReactNode; aside?: ReactNode; children: ReactNode; startOpen?: boolean }) {
  const [open, setOpen] = useRemembered('open:' + id, startOpen)
  return (
    <section className="section" data-section={id}>
      <h2><button aria-expanded={open} onClick={() => setOpen(!open)}>{icon}<span className="grow">{title}</span>{aside}<ChevronDown className="chev" size={18} aria-hidden /></button></h2>
      {open && <div className="panel">{children}</div>}
    </section>
  )
}
