/**
 * Reminders, two ways:
 *  1. A calendar file with alerts. Works everywhere, including iPhone with the app closed.
 *  2. Notifications from this app while it is open or in a background tab.
 * True push to a closed app needs an always-on push server, which this project deliberately doesn't have.
 */
import { clockIn } from '../lib/dates'
import type { Reminder } from '../lib/types'
import { today } from './actions'
import { inClaude } from './claude'
import { store } from './store'

export const canNotify = () => !inClaude() && typeof Notification !== 'undefined'

export function reminderText(r: Reminder): string {
  if (r.kind === 'checklist') return 'Open today’s checklist'
  if (r.kind === 'evening') return 'Evening review: finish the day and add a reflection'
  if (r.kind === 'outstanding') return 'See what’s still outstanding today'
  return store.get('habits', r.habit_id ?? '')?.name ?? 'Habit reminder'
}
/** null when there is nothing worth interrupting for. */
function message(r: Reminder): string | null {
  const s = store.summary(today())
  const left = s.overall.total - s.overall.done
  if (r.kind === 'outstanding') return left > 0 ? `${left} ${left === 1 ? 'objective' : 'objectives'} still open today` : null
  if (r.kind === 'habit') return s.lines.find(l => l.id === r.habit_id)?.done === false ? reminderText(r) : null
  return reminderText(r)
}

const SENT = 'daily-reminded'
export function checkReminders() {
  if (!canNotify() || Notification.permission !== 'granted') return
  const { hour, minute } = clockIn(store.settings.timezone)
  const now = hour * 60 + minute
  let sent: Record<string, string> = {}
  try { sent = JSON.parse(localStorage.getItem(SENT) ?? '{}') } catch { /* start again */ }
  for (const r of store.settings.reminders) {
    const [h, m] = r.time.split(':').map(Number)
    const late = now - (h * 60 + m)
    if (!r.on || late < 0 || late > 20 || sent[r.id] === today()) continue
    sent[r.id] = today()
    try { localStorage.setItem(SENT, JSON.stringify(sent)) } catch { /* may repeat once */ }
    const body = message(r)
    if (!body) continue
    const opts = { body, icon: 'icons/icon-192.png', tag: r.id }
    navigator.serviceWorker?.getRegistration().then(reg => { if (reg) return reg.showNotification('DAILY.', opts); new Notification('DAILY.', opts) }).catch(() => {})
  }
}

const escape = (s: string) => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n')
export function calendarFile(): string {
  const day = today().replaceAll('-', '')
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '')
  const events = store.settings.reminders.filter(r => r.on).map(r => [
    'BEGIN:VEVENT', `UID:daily-${r.id}@daily.app`, `DTSTAMP:${stamp}`,
    `DTSTART:${day}T${r.time.replace(':', '')}00`, 'DURATION:PT5M', 'RRULE:FREQ=DAILY',
    `SUMMARY:${escape('DAILY. ' + reminderText(r))}`, 'TRANSP:TRANSPARENT',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:DAILY.', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT',
  ].join('\r\n'))
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DAILY.//EN', ...events, 'END:VCALENDAR', ''].join('\r\n')
}
