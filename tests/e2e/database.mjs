/** Database and sign-in tests, run through the real API as two different people and as a stranger. */
import { createClient } from '@supabase/supabase-js'

export async function databaseTests(stack, ok) {
  const person = async email => {
    const c = createClient(stack.url, stack.anonKey, { auth: { persistSession: false } })
    const { data, error } = await c.auth.signUp({ email, password: 'correct horse battery' })
    if (error) throw error
    return { c, id: data.user.id }
  }
  const a = await person('a@example.com'), b = await person('b@example.com')
  const stranger = createClient(stack.url, stack.anonKey, { auth: { persistSession: false } })
  const t = { updated_at: 1000, deleted: false }, date = '2026-12-31'
  const habit = { id: 'h_bed', name: 'Bed made', category: 'environment', icon: 'BedSingle', kind: 'check', unit: '', target: null, target_high: null, target_mode: 'min', minutes: false, frequency: 'daily', weekdays: [1, 2, 3], times_per_week: 1, optional: false, xp: 5, streak: false, active: true, sort: 0, builtin: null, ...t }
  const up = (who, table, row) => who.c.from(table).upsert([{ ...row, user_id: row.user_id ?? who.id }], { onConflict: 'user_id,id' })
  const good = async (name, p) => { const { error } = await p; ok(!error, name, error?.message) }
  const bad = async (name, p) => { const { error } = await p; ok(!!error, name, 'was accepted') }

  await good('db: saves a habit', up(a, 'habits', habit))
  await good('db: saves a day', up(a, 'daily_records', { id: date, date, plan: [], ...t }))
  const entry = { id: `${date}:h_bed`, date, habit_id: 'h_bed', done: true, value: null, extras: {}, ...t }
  await good('db: saves an entry', up(a, 'habit_entries', entry))
  await up(a, 'habit_entries', { ...entry, updated_at: 3000, done: false })
  await up(a, 'habit_entries', { ...entry, updated_at: 2000, done: true })
  const { data: rows } = await a.c.from('habit_entries').select('*')
  ok(rows.length === 1 && rows[0].done === false && rows[0].updated_at === 3000, 'db: the newest change wins and there is one row', JSON.stringify(rows))
  ok(rows[0].date === date, 'db: the calendar date comes back exactly as sent')

  await bad('db: a mismatched id is refused, so duplicates cannot exist', up(a, 'habit_entries', { ...entry, id: 'other' }))
  await bad('db: negative numbers are refused', up(a, 'habit_entries', { ...entry, value: -1, updated_at: 9000 }))
  await bad('db: XP on a spiritual habit is refused', up(a, 'habits', { ...habit, id: 'q', category: 'spiritual', xp: 10 }))
  await bad('db: an entry for an unknown habit is refused', up(a, 'habit_entries', { ...entry, id: `${date}:nope`, habit_id: 'nope' }))
  await bad('db: an unknown prayer is refused', up(a, 'prayer_records', { id: `${date}:x`, date, prayer: 'x', done: true, ...t }))

  const tables = ['user_settings', 'habits', 'daily_records', 'habit_entries', 'prayer_records', 'priorities', 'journal_entries', 'xp_transactions', 'earned_achievements']
  let leaks = []
  for (const x of tables) { const { data } = await b.c.from(x).select('*'); if (data?.length) leaks.push(x) }
  ok(!leaks.length, 'security: another signed-in person sees none of my rows, in all 9 tables', leaks.join())
  leaks = []
  for (const x of tables) { const { data, error } = await stranger.from(x).select('*'); if (!error || data?.length) leaks.push(x) }
  ok(!leaks.length, 'security: someone signed out is refused by all 9 tables', leaks.join())
  await bad('security: writing a row as someone else is refused', up(b, 'habits', { ...habit, user_id: a.id, name: 'hacked', updated_at: 9e9 }))
  await b.c.from('habits').update({ name: 'hacked' }).eq('user_id', a.id)
  ok((await a.c.from('habits').select('name')).data[0].name === 'Bed made', 'security: changing someone else’s row does nothing')
  await bad('security: rows cannot be hard-deleted through the API', a.c.from('habits').delete().eq('id', 'h_bed'))
  await bad('security: a stranger cannot call account deletion', stranger.rpc('delete_my_account'))
  const rls = stack.sql(`select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not (relrowsecurity and relforcerowsecurity)`)
  ok(rls === '0', 'security: row level security is on, and forced, for every table')
  ok(!!(await stranger.auth.signInWithPassword({ email: 'a@example.com', password: 'wrong password' })).error, 'auth: a wrong password is refused')

  await up(a, 'habits', { ...habit, id: 'future', updated_at: Date.now() + 9e11 })
  await up(a, 'habits', { ...habit, id: 'future', name: 'later', updated_at: Date.now() + 400_000 })
  ok((await a.c.from('habits').select('name').eq('id', 'future')).data[0].name === 'later', 'db: a device with a wildly wrong clock cannot block later changes')

  await up(b, 'habits', habit)
  const { error } = await a.c.rpc('delete_my_account')
  const left = stack.sql(`select (select count(*) from auth.users where id = '${a.id}') + (select count(*) from habits where user_id = '${a.id}') + (select count(*) from habit_entries) + (select count(*) from daily_records)`)
  ok(!error && left === '0', 'account: deletion removes the login and every row', error?.message ?? left)
  ok((await b.c.from('habits').select('*')).data.length === 1, 'account: deletion leaves other people’s data alone')
}
