/** End-to-end tests of the production build in Chrome, against a real local Supabase. `npm run build` first. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { extname, join } from 'node:path'
import { chromium, devices } from 'playwright-core'
import { databaseTests } from './database.mjs'
import { demoBackup } from './demo.mjs'
import { startStack } from './stack.mjs'

const SHOTS = 'test-results'
mkdirSync(SHOTS, { recursive: true })
let pass = 0; const fails = []
const ok = (c, name, detail = '') => { if (c) { pass++; console.log('ok   ' + name) } else { fails.push(name); console.log('FAIL ' + name + ' ' + detail) } }

// Served from /daily/, exactly as GitHub Pages does.
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }
const web = http.createServer((q, s) => {
  const p = new URL(q.url, 'http://x').pathname
  const f = join('dist', p.replace(/^\/daily\//, '') || 'index.html')
  if (!p.startsWith('/daily/') || !existsSync(f)) { s.writeHead(404); return s.end() }
  s.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); s.end(readFileSync(f))
})
await new Promise(r => web.listen(4173, '127.0.0.1', r))
const APP = 'http://127.0.0.1:4173/daily/'

const stack = await startStack()
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server'] })
const errors = []
const watch = (page, who) => { page.on('pageerror', e => errors.push(`${who}: ${e.message}`)); page.on('console', m => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to load resource|ERR_FAILED/.test(m.text())) errors.push(`${who}: ${m.text()}`) }) }
const phoneOpts = { ...devices['iPhone 14'], defaultBrowserType: undefined, timezoneId: 'Europe/London', locale: 'en-GB' }
const tick = (p, name) => p.getByRole('checkbox', { name, exact: false }).first()
const isOn = async (p, name) => (await tick(p, name).getAttribute('aria-checked')) === 'true'
const xp = async p => Number((await p.locator('.stat b').first().innerText()).replace(',', ''))
const synced = p => p.locator('.status:visible', { hasText: 'Synced' }).waitFor({ timeout: 15000 })
const box = (p, label) => p.getByRole('textbox', { name: label, exact: false }).first()
const enter = async (p, label, v) => { await box(p, label).fill(v); await box(p, label).press('Enter') }

try {
  await databaseTests(stack, ok)

  /* ------------------------------------------------ one phone, on-device */
  const phoneCtx = await browser.newContext(phoneOpts)
  const phone = await phoneCtx.newPage(); watch(phone, 'phone')
  await phone.goto(APP)
  await phone.getByRole('heading', { level: 1 }).waitFor()
  ok(await phone.locator('.status:visible', { hasText: 'On this device' }).isVisible(), 'opens straight into Today, with no account needed')
  await tick(phone, 'Bed made').tap(); await tick(phone, 'Room cleaned').tap()
  ok(await xp(phone) === 15, 'ticking two habits earns 5 + 10 XP')
  await enter(phone, 'Calories', '2210')
  await phone.reload(); await phone.locator('.hero').waitFor()
  ok(await isOn(phone, 'Bed made') && await xp(phone) === 15, 'scenario 1: ticks survive a refresh')
  ok(await box(phone, 'Calories').inputValue() === '2,210', 'scenario 2: calories survive a refresh')
  for (let i = 0; i < 5; i++) await tick(phone, 'Room cleaned').tap()
  ok(await xp(phone) === 5, 'scenario 5: unticking takes the XP back')
  await tick(phone, 'Room cleaned').tap()
  ok(await xp(phone) === 15, 'scenario 5: reticking restores it once')
  await enter(phone, 'Steps', '6000'); ok(await xp(phone) === 15, 'entering 6,000 steps earns nothing')
  await enter(phone, 'Steps', '10,250'); ok(await xp(phone) === 35, 'reaching 10,000 earns 20 XP')
  for (const [l, v, m] of [['Steps', '-50', 'below zero'], ['Steps', 'lots', 'numbers only'], ['Sleep', '30', '24 or less'], ['Steps', '9999999', '200,000 or less']]) {
    await box(phone, l).fill(v); await box(phone, l).press('Enter')
    ok(await phone.getByRole('alert').filter({ hasText: m }).count() === 1, `scenario 12: “${v}” in ${l} is refused with a reason`)
    await box(phone, l).fill(l === 'Steps' ? '10250' : ''); await box(phone, l).press('Enter')
  }
  await phone.getByRole('button', { name: '+500 ml' }).tap(); await phone.getByRole('button', { name: '+1 L' }).tap(); await phone.getByRole('button', { name: 'Take away 250 ml' }).tap()
  ok(await box(phone, 'Water, L').inputValue() === '1.25', 'water quick-add and correction')
  for (const p of ['Fajr', 'Zuhr', 'Asr', 'Maghrib', 'Isha']) await tick(phone, p).tap()
  ok(await xp(phone) === 35, 'five prayers: recorded, no XP')
  await box(phone, 'Priority 1').fill('Refresh mid-typing')
  await phone.reload(); await phone.locator('.hero').waitFor()
  ok(await box(phone, 'Priority 1').inputValue() === 'Refresh mid-typing', 'scenario 11: refreshing before a save finishes loses nothing')
  await tick(phone, 'Workout').tap(); await phone.getByRole('radio', { name: 'Cardio' }).tap(); await enter(phone, 'Workout duration', '35')

  /* ----------------------------------------------- yesterday and history */
  const day = (n = 0) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Europe/London' })
  await phone.goto(APP + '#day-' + day(-1))
  await enter(phone, 'Steps', '3000')
  await phone.goto(APP + '#today'); await phone.locator('.hero').waitFor()
  ok(await box(phone, 'Steps').inputValue() === '10,250', 'scenario 4: editing yesterday leaves today’s steps alone')

  /* --------------------------------------------- quote, days either side */
  const quote = p => p.locator('.quote blockquote').innerText()
  const first = await quote(phone)
  ok(first.length > 10 && await phone.locator('.quote figcaption b').innerText() !== '', 'Today opens with a credited quote')
  const drawn = new Set([first])
  for (let i = 0; i < 6; i++) { await phone.getByRole('button', { name: 'Randomise' }).tap(); await phone.waitForTimeout(60); drawn.add(await quote(phone)) }
  const swapped = await quote(phone)
  ok(drawn.size >= 6, 'randomise gives a different quote each time')
  await phone.reload(); await phone.locator('.quote blockquote').waitFor()
  ok(await quote(phone) === swapped, 'the randomised quote stays for the day')
  await phone.getByRole('button', { name: 'Today’s quote' }).tap()
  ok(await quote(phone) === first, 'and the day’s own quote is one tap back')
  await phone.getByRole('button', { name: /^Previous day/ }).tap(); await phone.getByRole('button', { name: /^Previous day/ }).tap()
  ok(phone.url().endsWith('#day-' + day(-2)), 'the back button steps through past days')
  await phone.getByRole('button', { name: 'Back to today' }).tap(); await phone.locator('.hero').waitFor()
  const before = await xp(phone), medalLine = await phone.locator('.medalstat').innerText()
  await phone.getByRole('button', { name: /^Next day/ }).tap()
  await phone.getByText('its XP is added when the day arrives').waitFor()
  await tick(phone, 'Bed made').tap(); await enter(phone, 'Steps', '11000'); await box(phone, 'Priority 1').fill('Ring the dentist'); await box(phone, 'Priority 1').press('Enter')
  await phone.reload(); await phone.locator('.day').waitFor()
  ok(phone.url().endsWith('#day-' + day(1)) && await isOn(phone, 'Bed made') && await box(phone, 'Steps').inputValue() === '11,000' && await box(phone, 'Priority 1').inputValue() === 'Ring the dentist', 'tomorrow can be filled in and is kept')
  await phone.getByRole('button', { name: 'Back to today' }).tap(); await phone.locator('.hero').waitFor()
  ok(before === 50 && await xp(phone) === before && await box(phone, 'Steps').inputValue() === '10,250' && await phone.locator('.medalstat').innerText() === medalLine, 'filling in tomorrow gives no XP yet and leaves today alone')
  await phone.goto(APP + '#history')
  if (day().slice(0, 7) !== day(1).slice(0, 7)) await phone.getByRole('button', { name: 'Next month' }).tap()
  ok(await phone.locator('.calendar .cell.planned').count() === 1, 'the calendar marks the day filled in ahead')

  /* -------------------------------------------------------- habits */
  await phone.goto(APP + '#preferences')
  await phone.getByRole('radio', { name: 'Habits', exact: true }).tap()
  const dev = phone.locator('.setpanel', { hasText: 'Personal development' })
  await dev.getByRole('button', { name: 'Add a habit' }).tap()
  await phone.getByLabel('Name', { exact: true }).fill('Pages of Arabic')
  await phone.getByRole('radio', { name: 'Enter a number' }).tap()
  await phone.getByLabel('Unit').fill('pages')
  await box(phone, 'Target').fill('4'); await phone.getByRole('button', { name: 'Save habit' }).tap()
  await phone.goto(APP + '#today')
  await enter(phone, 'Pages of Arabic', '5')
  const withCustom = await xp(phone)
  ok(withCustom === 60, 'a custom number habit appears at once and earns its own XP', String(withCustom))
  await phone.goto(APP + '#preferences')
  await phone.getByRole('button', { name: 'Edit Pages of Arabic' }).tap(); await phone.getByRole('button', { name: 'Delete', exact: true }).tap(); await phone.getByRole('button', { name: 'Delete habit' }).tap()
  await phone.goto(APP + '#today')
  ok(await box(phone, 'Pages of Arabic').inputValue() === '5' && await xp(phone) === 60, 'scenario 7: a deleted habit keeps what was recorded')
  await phone.goto(APP + '#preferences'); await phone.getByRole('radio', { name: 'Targets' }).tap()
  await enter(phone, 'Steps target', '12000'); await enter(phone, 'Calorie range, from', '900')
  ok(await phone.getByText('Use 1,200 or more').isVisible(), 'a very low calorie range can’t be set as a scored target')
  await phone.goto(APP + '#today')
  ok(await box(phone, 'Steps').inputValue() === '10,250' && await xp(phone) === 40, 'scenario 6: a new target rescores today and keeps the number')

  /* ----------------------------------------------- connect, sign up, sync */
  await phone.goto(APP + '#preferences'); await phone.getByRole('radio', { name: 'Sync and account' }).tap()
  const connect = async p => { await p.getByLabel('Project URL').fill(stack.url); await p.getByLabel('Publishable (anon) key').fill(stack.anonKey); await p.getByRole('button', { name: 'Connect' }).click(); await p.getByRole('heading', { name: 'Sign in' }).waitFor() }
  await connect(phone)
  await phone.getByRole('button', { name: 'Create an account' }).tap()
  await phone.getByLabel('Email').fill('me@example.com'); await phone.getByLabel('Password').fill('correct horse battery'); await phone.getByRole('button', { name: 'Create account' }).tap()
  await synced(phone); await phone.goto(APP + '#today')
  ok(await xp(phone) === 40, 'entries made before signing in come into the account')

  const pcCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/London', locale: 'en-GB' })
  const pc = await pcCtx.newPage(); watch(pc, 'pc')
  await pc.goto(APP + '#preferences'); await pc.getByRole('radio', { name: 'Sync and account' }).click(); await connect(pc)
  await pc.getByLabel('Email').fill('me@example.com'); await pc.getByLabel('Password').fill('wrong password'); await pc.locator('form').getByRole('button', { name: 'Sign in' }).click()
  ok(await pc.getByText('don’t match an account').waitFor().then(() => true), 'a wrong password gets a plain explanation')
  await pc.getByLabel('Password').fill('correct horse battery'); await pc.locator('form').getByRole('button', { name: 'Sign in' }).click()
  await synced(pc); await pc.goto(APP + '#today')
  ok(await isOn(pc, 'Bed made') && await isOn(pc, 'Fajr') && await xp(pc) === 40 && await box(pc, 'Steps').inputValue() === '10,250', 'scenario 3: the PC shows what the phone recorded')
  ok(await pc.locator('.quote blockquote').innerText() === await phone.locator('.quote blockquote').innerText(), 'both devices show the same quote of the day')
  await pc.getByRole('button', { name: /^Next day/ }).click()
  ok(await isOn(pc, 'Bed made') && await box(pc, 'Priority 1').inputValue() === 'Ring the dentist', 'days filled in ahead sync too')
  await pc.goto(APP + '#today'); await pc.locator('.hero').waitFor()
  await tick(pc, 'Desk organised').click(); await pc.waitForTimeout(400); await synced(pc); await pc.waitForTimeout(1500)
  await phone.bringToFront(); await phone.evaluate(() => window.dispatchEvent(new Event('focus')))
  await phone.waitForFunction(() => document.querySelector('.stat b').textContent === '45', null, { timeout: 15000 })
  ok(await isOn(phone, 'Desk organised'), 'scenario 3: and the phone picks up the PC’s change')

  /* ------------------------------------------------------------ offline */
  await phone.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready)
  await phone.reload(); await phone.locator('.hero').waitFor(); await synced(phone)
  await phoneCtx.setOffline(true)
  await tick(phone, 'Dishes cleared').tap()
  await phone.locator('.status:visible', { hasText: 'Offline, saved here' }).waitFor({ timeout: 15000 })
  await phone.reload(); await phone.locator('.hero').waitFor({ timeout: 15000 })
  ok(await isOn(phone, 'Dishes cleared') && await xp(phone) === 50, 'scenario 10: opens and saves with no internet, even after a refresh')
  await phone.locator('.quote blockquote').waitFor(); await phone.getByRole('button', { name: 'Randomise' }).tap(); ok((await quote(phone)).length > 10, 'quotes and randomise work offline')
  await phone.goto(APP + '#progress'); ok(await phone.getByRole('heading', { name: 'Daily completion' }).waitFor({ timeout: 8000 }).then(() => true), 'graphs open offline')
  await phone.goto(APP + '#today')
  await tick(pc, 'Dishes cleared').click(); await tick(pc, 'General tidying').click(); await pc.waitForTimeout(400); await synced(pc); await pc.waitForTimeout(1500)
  await phoneCtx.setOffline(false); await phone.evaluate(() => window.dispatchEvent(new Event('online')))
  await phone.waitForFunction(() => document.querySelector('.stat b').textContent === '55', null, { timeout: 20000 })
  await synced(phone); await phone.waitForTimeout(2500)
  ok(await xp(phone) === 55, 'the same task ticked on both devices while apart counts once')
  const uid = stack.sql(`select id from auth.users where email = 'me@example.com'`)
  const dupes = stack.sql(`select count(*) from (select date, habit_id from habit_entries where user_id = '${uid}' group by 1, 2 having count(*) > 1) d`)
  ok(dupes === '0' && stack.sql(`select sum(amount) from xp_transactions where user_id = '${uid}' and date = '${day()}'`) === '55', 'the database has no duplicates and its ledger agrees with both screens')
  ok(stack.sql(`select count(*) from daily_records where user_id = '${uid}' and date = '${day()}'`) === '1', 'one record for today after two devices opened it')

  /* ----------------------------------------------------------- midnight */
  const lateCtx = await browser.newContext({ ...phoneOpts, viewport: { width: 390, height: 844 } })
  const late = await lateCtx.newPage(); watch(late, 'midnight')
  await late.clock.install({ time: new Date('2027-03-27T23:58:00Z') })
  await late.goto(APP); await late.locator('.hero').waitFor()
  await tick(late, 'Bed made').tap()
  ok(await late.getByText('Saturday 27 March').isVisible(), 'the evening before the clocks change')
  const lateQuote = await quote(late)
  await late.getByRole('button', { name: 'Randomise' }).tap(); const lateSwap = await quote(late)
  await late.getByRole('button', { name: /^Next day/ }).tap(); await tick(late, 'Desk organised').tap()
  await late.goto(APP + '#today'); await late.locator('.hero').waitFor()
  await late.clock.runFor(3 * 60_000)
  await late.getByText('Sunday 28 March').first().waitFor({ timeout: 5000 })
  ok(!(await isOn(late, 'Bed made')), 'scenario 9: at midnight an open app moves to a fresh day by itself')
  ok(await isOn(late, 'Desk organised') && await xp(late) === 5, 'what was filled in ahead is there, and its XP arrives with the day')
  const newQuote = await quote(late)
  ok(newQuote !== lateQuote && newQuote !== lateSwap, 'the quote changes by itself at midnight')
  await late.getByRole('button', { name: /past midnight/ }).tap(); await late.getByRole('heading', { name: /27 March 2027/ }).waitFor()
  ok(await isOn(late, 'Bed made'), 'and yesterday is one tap away, intact')
  await late.goto(APP + '#preferences'); await late.getByRole('radio', { name: 'Profile and dates' }).tap()
  await late.getByLabel('Time zone').selectOption('Pacific/Honolulu'); await late.goto(APP + '#today'); await late.getByText('Saturday 27 March').first().waitFor()
  ok(await isOn(late, 'Bed made'), 'scenario 8: changing time zone shows the right day and moves nothing')
  await lateCtx.close()

  /* -------------------------------------- two years of records, all sizes */
  const demoCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true })
  const demo = await demoCtx.newPage(); watch(demo, 'demo')
  await demo.goto(APP + '#preferences'); await demo.getByRole('radio', { name: 'Your data' }).click()
  const grab = async name => { const [d] = await Promise.all([demo.waitForEvent('download'), demo.getByRole('button', { name }).click()]); return readFileSync(await d.path(), 'utf8') }
  const habits = JSON.parse(await grab('Save backup')).tables.habits
  writeFileSync(SHOTS + '/demo.json', demoBackup(day(), 700, habits))
  await demo.locator('input[type=file]').setInputFiles(SHOTS + '/demo.json')
  await demo.getByText('It holds').waitFor(); await demo.getByRole('button', { name: 'Restore', exact: true }).click(); await demo.getByText('Backup restored').waitFor()
  const csv = await grab('Save CSV')
  ok(csv.split('\r\n').length > 600, 'two years restore from a backup and export as CSV')
  await demo.waitForTimeout(1500)
  await demo.goto(APP + '#today'); await demo.reload()
  const t0 = Date.now(); await demo.locator('.hero').waitFor(); ok(Date.now() - t0 < 3000, `opens in ${Date.now() - t0} ms with two years of records`)
  const cost = await demo.evaluate(async () => { const b = [...document.querySelectorAll('.tile')][0]; const t = performance.now(); b.click(); await new Promise(r => requestAnimationFrame(() => r())); return performance.now() - t })
  ok(cost < 150, `a tick responds in ${Math.round(cost)} ms with two years of records`)

  // Graph figures against an independent sum from the exported file.
  const rows = csv.replace('\uFEFF', '').split('\r\n').map(l => l.split(','))
  const col = rows[0].indexOf('Steps (steps)')
  const last30 = rows.slice(1).filter(r => r[0] > day(-30) && r[0] <= day() && r[col]).map(r => Number(r[col]))
  const avg = Math.round(last30.reduce((a, b) => a + b, 0) / last30.length).toLocaleString('en-GB')
  await demo.goto(APP + '#progress'); await demo.getByRole('radio', { name: 'Health' }).click(); await demo.getByRole('radio', { name: '30 days' }).click()
  const steps = await demo.locator('.card', { hasText: 'Steps' }).first().innerText()
  ok(steps.includes(avg), `the 30-day step average on screen (${avg}) matches the exported records`, steps.slice(0, 120))

  ok(await demo.locator('.recharts-bar-rectangle').count() > 50 && await demo.locator('.recharts-line-curve').count() === 2, 'every health graph draws its marks')

  const sizes = [['small-iphone', 320, 568], ['iphone', 390, 844], ['iphone-pro-max', 440, 956], ['tablet', 820, 1180], ['laptop', 1366, 768], ['desktop', 1920, 1080], ['wide', 2560, 1440]]
  const views = [['today', '#today'], ['day', '#day-' + day(-3)], ['ahead', '#day-' + day(3)], ['history', '#history'], ...['Overview', 'XP and medals', 'Health', 'Prayer', 'Habits', 'Months'].map(t => ['progress-' + t.split(' ')[0].toLowerCase(), '#progress', t]), ...['Habits', 'Targets', 'Scoring and categories', 'XP, medals and streaks', 'Appearance', 'Profile and dates', 'Reminders', 'Sync and account', 'Your data'].map(t => ['settings-' + t.split(/[ ,]/)[0].toLowerCase(), '#preferences', t])]
  for (const [size, width, height] of sizes) {
    await demo.setViewportSize({ width, height })
    const wrong = []
    for (const [name, hash, tab] of views) {
      await demo.goto(APP + hash)
      if (tab) await demo.locator('.page > .choice, .settings > .choice').getByRole('radio', { name: tab, exact: true }).click()
      await demo.waitForTimeout(120)
      const r = await demo.evaluate(w => {
        const out = []
        if (document.documentElement.scrollWidth > w) out.push('page scrolls sideways')
        const inScroller = e => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true; return false }
        for (const e of document.querySelectorAll('main *, .nav *')) {
          const b = e.getBoundingClientRect()
          if (b.width && b.right > w + 1 && !inScroller(e) && !e.closest('svg') && !e.closest('.chart')) { out.push(`${e.className || e.tagName} past the edge`); break }
        }
        for (const e of document.querySelectorAll('main button, main input:not([hidden]), main select')) {
          const b = e.getBoundingClientRect()
          if (b.width && !e.closest('.heat') && (b.height < 31 || b.width < 28)) { out.push(`small target: ${e.textContent || e.ariaLabel}`); break }
        }
        return out
      }, width)
      if (r.length) wrong.push(`${name}: ${r.join(', ')}`)
      if (['iphone', 'desktop', 'tablet', 'small-iphone'].includes(size)) { await demo.waitForTimeout(650); await demo.screenshot({ path: `${SHOTS}/${size}-${name}.png`, fullPage: true }) }
    }
    if (['small-iphone', 'iphone'].includes(size)) {
      // Every quote in the bank, longest included, has to fit this screen.
      await demo.goto(APP + '#today'); await demo.locator('.quote blockquote').waitFor()
      const all = JSON.parse(readFileSync('src/data/quotes.json', 'utf8'))
      const long = await demo.evaluate(all => { const f = document.querySelector('.quote figure'), w = document.querySelector('.quote').clientWidth; const keep = f.innerHTML; let bad = 0, tall = 0
        for (const q of all) { f.querySelector('blockquote').firstChild.data = q.text; if (f.scrollWidth > w) bad++; tall = Math.max(tall, f.offsetHeight) } f.innerHTML = keep; return { bad, tall } }, all)
      if (long.bad) wrong.push(`${long.bad} quotes too wide`)
      if (size === 'iphone' && long.tall > 420) wrong.push(`a quote ${long.tall}px tall`)
    }
    ok(!wrong.length, `layout at ${width}×${height} (${size}): all ${views.length} screens fit`, wrong.join(' | '))
  }
  await demo.setViewportSize({ width: 390, height: 844 })
  await demo.goto(APP + '#preferences'); await demo.getByRole('radio', { name: 'Appearance' }).click(); await demo.getByRole('radio', { name: 'Light' }).click()
  for (const [n, h] of [['today', '#today'], ['progress', '#progress'], ['history', '#history'], ['ahead', '#day-' + day(3)]]) { await demo.goto(APP + h); await demo.waitForTimeout(700); await demo.screenshot({ path: `${SHOTS}/light-${n}.png`, fullPage: true }) }
  ok(await demo.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(241, 241, 239)', 'light mode applies')

  /* ------------------------------------------------------- PWA, deletion */
  const man = JSON.parse(readFileSync('dist/manifest.webmanifest', 'utf8'))
  ok(man.display === 'standalone' && man.icons.every(i => existsSync('dist/' + i.src)) && ['192x192', '512x512'].every(s => man.icons.some(i => i.sizes === s)) && man.icons.some(i => i.purpose === 'maskable'), 'installable: manifest and every icon present')
  ok(await phone.evaluate(async () => (await navigator.serviceWorker.getRegistration()).active?.state) === 'activated', 'service worker active under /daily/')
  await pc.goto(APP + '#preferences'); await pc.getByRole('radio', { name: 'Your data' }).click()
  await pc.getByRole('button', { name: 'Delete account' }).click()
  ok(await pc.getByRole('button', { name: 'Delete for good' }).isDisabled(), 'account deletion waits for DELETE to be typed')
  await pc.getByLabel('Type DELETE').fill('delete'); await pc.getByRole('button', { name: 'Delete for good' }).click(); await pc.getByRole('heading', { name: 'Sign in' }).waitFor()
  ok(stack.sql(`select (select count(*) from auth.users where id = '${uid}') + (select count(*) from habit_entries where user_id = '${uid}')`) === '0', 'deleting the account from the app empties the database')
  ok(!errors.length, 'no errors in the browser console', errors.slice(0, 5).join(' | '))
} catch (e) { fails.push('crashed'); console.log(e); for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}/crash-${i}.png` }).catch(() => {}) } finally { await browser.close(); await stack.stop(); web.close() }
console.log(`\n${pass} passed, ${fails.length} failed`)
for (const f of fails) console.log('  ' + f)
process.exit(fails.length ? 1 : 0)
