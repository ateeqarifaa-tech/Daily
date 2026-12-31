/** Backups: JSON (complete, restorable) and CSV (one line per day, for spreadsheets). */
import { isISODate, type ISODate } from '../lib/dates'
import { PRAYERS } from '../lib/defaults'
import { isDone } from '../lib/engine'
import { TABLES, type AnyRow, type RowOf, type Table } from '../lib/types'
import { settle } from './actions'
import { claudeUse, inClaude } from './claude'
import { store } from './store'

export function exportJson(): string {
  const tables = Object.fromEntries(TABLES.map(t => [t, store.all(t, t === 'habits')]))
  return JSON.stringify({ app: 'DAILY.', version: 1, exported_at: new Date().toISOString(), tables }, null, 1)
}

const cell = (v: unknown) => {
  let s = v == null ? '' : String(v)
  // Stop a spreadsheet running typed text as a formula.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export function exportCsv(): string {
  const days = store.trackedDays()
  const habits = store.all('habits', true).sort((a, b) => a.sort - b.sort)
    .filter(h => !h.deleted || days.some(d => store.day(d.date).entries.has(h.id)))
  const head = ['Date', 'Completion %', 'Objectives done', 'Objectives', 'XP',
    ...PRAYERS.map(p => p.name), 'Tahajjud',
    ...habits.flatMap(h => [
      h.kind === 'number' ? `${h.name} (${h.unit})` : h.name,
      ...(h.kind === 'number' ? [`${h.name} target met`] : []),
      ...(h.minutes || h.builtin === 'workout' ? [`${h.name} minutes`] : []),
      ...(h.builtin === 'workout' ? ['Workout type', 'Workout notes'] : []),
      ...(h.builtin === 'sleep' ? ['Sleep quality (1-5)'] : []),
    ]),
    'Priorities', 'Went well', 'Improve', 'Biggest achievement', 'Notes']
  const yn = (b: unknown) => (b ? 'yes' : 'no')
  const lines = days.map(s => {
    const d = store.day(s.date)
    const plan = new Map((d.plan ?? []).map(p => [p.id, p]))
    return [s.date, s.overall.pct, s.overall.done, s.overall.total, s.xp,
      ...PRAYERS.map(p => yn(d.prayers.get(p.key))), yn(d.prayers.get('tahajjud')),
      ...habits.flatMap(h => {
        const e = d.entries.get(h.id), item = plan.get(h.id)
        const met = item ? yn(isDone(item, e, d.priorities)) : ''
        return [
          h.kind === 'number' ? e?.value ?? '' : met,
          ...(h.kind === 'number' ? [met] : []),
          ...(h.minutes || h.builtin === 'workout' ? [e?.extras.minutes ?? ''] : []),
          ...(h.builtin === 'workout' ? [e?.extras.type ?? '', e?.extras.notes ?? ''] : []),
          ...(h.builtin === 'sleep' ? [e?.extras.quality ?? ''] : []),
        ]
      }),
      d.priorities.filter(p => p.title).map(p => `${p.done ? '[x]' : '[ ]'} ${p.title}`).join('; '),
      d.journal?.went_well, d.journal?.improve, d.journal?.achievement, d.journal?.notes,
    ].map(cell).join(',')
  })
  return '\uFEFF' + [head.map(cell).join(','), ...lines].join('\r\n')
}

export interface Backup { exported_at: string; rows: { table: Table; row: AnyRow }[]; days: number }

const str = (v: unknown, max = 100_000) => typeof v === 'string' && v.length <= max
const fin = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const checks: { [T in Table]: (r: Record<string, unknown>) => boolean } = {
  user_settings: r => r.id === 'settings' && obj(r.data),
  habits: r => str(r.name, 120) && str(r.category) && ['check', 'number', 'auto'].includes(r.kind as string) && Array.isArray(r.weekdays) && fin(r.xp),
  daily_records: r => r.id === r.date && Array.isArray(r.plan) && r.plan.every(p => obj(p) && str(p.id) && str(p.name)),
  habit_entries: r => r.id === `${r.date}:${r.habit_id}` && typeof r.done === 'boolean' && (r.value === null || (fin(r.value) && (r.value as number) >= 0)) && obj(r.extras),
  prayer_records: r => r.id === `${r.date}:${r.prayer}` && typeof r.done === 'boolean',
  priorities: r => r.id === `${r.date}:${r.position}` && str(r.title, 300) && typeof r.done === 'boolean',
  journal_entries: r => r.id === r.date && ['went_well', 'improve', 'achievement', 'notes'].every(k => str(r[k])),
  xp_transactions: r => r.id === `${r.date}:${r.source}` && fin(r.amount),
  earned_achievements: r => isISODate(r.earned_on),
}
/** Read a backup completely before touching anything. Throws a plain message if any part is wrong. */
export function readBackup(text: string): Backup {
  let j: unknown
  try { j = JSON.parse(text) } catch { throw new Error('This file isn’t a DAILY. backup: it isn’t valid JSON.') }
  if (!obj(j) || j.app !== 'DAILY.' || !obj(j.tables)) throw new Error('This file isn’t a DAILY. backup. Choose a file saved with “Back up everything”.')
  if (j.version !== 1) throw new Error('This backup was made by a newer version of DAILY. Update the app, then try again.')
  const rows: Backup['rows'] = []
  for (const t of TABLES) {
    const list = j.tables[t] ?? []
    if (!Array.isArray(list)) throw new Error(`The backup is damaged (${t}). Nothing was changed.`)
    for (const r of list) {
      const dated = !obj(r) || !('date' in r) || isISODate(r.date)
      if (!obj(r) || !str(r.id, 200) || !dated || !checks[t](r)) throw new Error(`The backup is damaged (${t}). Nothing was changed.`)
      rows.push({ table: t, row: r as unknown as AnyRow })
    }
  }
  const habits = new Set(rows.filter(r => r.table === 'habits').map(r => r.row.id))
  const dates = new Set(rows.filter(r => r.table === 'daily_records').map(r => r.row.id))
  for (const { row } of rows) {
    if ('date' in row && !dates.has(row.date)) throw new Error('The backup is damaged (a day is missing). Nothing was changed.')
    const h = 'habit_id' in row ? row.habit_id : 'source' in row ? row.source : null
    if (h && !habits.has(h)) throw new Error('The backup is damaged (a habit is missing). Nothing was changed.')
  }
  return { exported_at: String(j.exported_at ?? ''), rows, days: dates.size }
}
/** Put a backup's records in place. Days and habits that aren't in the file are left alone. */
export function restore(b: Backup) {
  const dates = new Set<ISODate>()
  store.batch(() => {
    for (const { table, row } of b.rows) {
      const { updated_at: _u, ...rest } = row
      store.put(table, rest as Omit<RowOf[typeof table], 'updated_at' | 'deleted'>)
      if ('date' in row) dates.add(row.date)
    }
  })
  settle(dates)
}

/** Hand the user a file: a download in a browser, or Claude's own save box inside Claude. */
export async function saveFile(filename: string, data: string, type: string): Promise<boolean> {
  if (inClaude()) {
    const d = await claudeUse<{ save(f: { filename: string; data: Blob }): Promise<unknown> }>('downloads')
    if (!d) return false
    try { await d.save({ filename, data: new Blob([data], { type }) }); return true } catch { return false }
  }
  const file = new File([data], filename, { type })
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent))
  if (ios && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true } catch (e) { return (e as Error).name !== 'AbortError' ? download(file) : false }
  }
  return download(file)
}
function download(file: File) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  return true
}

