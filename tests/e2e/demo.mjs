/** Invented records for layout tests only. Never bundled with the app and never loaded by it. */
export function demoBackup(today, days, habits) {
  const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const t = { updated_at: 5, deleted: false }
  const out = { user_settings: [], habits, daily_records: [], habit_entries: [], prayer_records: [], priorities: [], journal_entries: [], xp_transactions: [], earned_achievements: [] }
  const core = ({ id, name, category, icon, kind, unit, target, target_high, target_mode, minutes, frequency, times_per_week, optional, xp, builtin }) => ({ id, name, category, icon, kind, unit, target, target_high, target_mode, minutes, frequency, times_per_week, optional, xp, builtin })
  const plan = [...habits].sort((a, b) => a.sort - b.sort).map(core)
  const value = { h_steps: q => 3500 + q * 9500, h_calories: q => 1700 + q * 950, h_protein: q => 105 + q * 85, h_water: q => 1250 + Math.round(q * 8) * 250, h_sleep: q => 5.5 + Math.round(q * 6) / 2 }
  for (let i = days - 1; i >= 0; i--) {
    const date = add(today, -i)
    if (rnd() < 0.04 && i) continue
    const mood = 0.5 + 0.35 * Math.sin(i / 17) * 0.5 + (days - i) / days * 0.25
    out.daily_records.push({ id: date, date, plan, ...t })
    for (const h of habits) {
      if (h.kind === 'auto') continue
      const q = Math.min(1, Math.max(0, mood + (rnd() - 0.5) * 0.9))
      const e = { id: `${date}:${h.id}`, date, habit_id: h.id, done: false, value: null, extras: {}, ...t }
      if (h.kind === 'number') e.value = Math.round((value[h.id]?.(q) ?? q * 10) * (h.id === 'h_sleep' ? 2 : 1)) / (h.id === 'h_sleep' ? 2 : 1)
      else e.done = h.frequency === 'weekly' ? rnd() < h.times_per_week / 8 : rnd() < mood + 0.1
      if (h.id === 'h_workout' && e.done) e.extras = { type: 'Strength training', minutes: 55, notes: '' }
      if (h.id === 'h_sleep') e.extras = { quality: 1 + Math.floor(q * 4.9) }
      out.habit_entries.push(e)
    }
    for (const [k, p] of [['fajr', 0.78], ['zuhr', 0.93], ['asr', 0.88], ['maghrib', 0.97], ['isha', 0.9], ['tahajjud', 0.1]]) if (rnd() < p) out.prayer_records.push({ id: `${date}:${k}`, date, prayer: k, done: true, ...t })
    ;['Finish logbook entry', 'Reply to supervisor', 'Plan tomorrow'].forEach((title, position) => out.priorities.push({ id: `${date}:${position}`, date, position, title, notes: '', done: rnd() < mood + 0.15, ...t }))
    if (i % 4 === 0) out.journal_entries.push({ id: date, date, went_well: 'Stayed focused through the afternoon', improve: 'Start earlier', achievement: 'Finished the reading I had been putting off', notes: '', ...t })
  }
  return JSON.stringify({ app: 'DAILY.', version: 1, exported_at: today + 'T12:00:00Z', tables: out })
}
