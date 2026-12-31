/** The single-file Claude edition, against a stand-in for Claude's page storage that follows its documented rules. */
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
const fails = []; let pass = 0
const ok = (c, n, d = '') => { c ? pass++ : fails.push(n); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : ' ' + d)) }
const docs = new Map(); let down = false
const merge = (a, b) => { for (const k in b) a[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] ? merge(a[k], b[k]) : b[k]; return a }
const call = (op, path, data, w) => {
  if (down) throw new Error('unavailable')
  if (path.split('/').length % 2 !== (op === 'list' ? 1 : 0)) throw new TypeError('bad path ' + path)
  if (data && JSON.stringify(data).length > 256 * 1024) throw new Error('invalid_argument: too large')
  if (op === 'list') return [...docs].filter(([p, d]) => p.startsWith(path + '/') && (!w || d[w[0]] > w[1])).map(([p, d]) => ({ id: p.split('/').pop(), data: d }))
  if (op === 'get') return docs.get(path) ?? null
  if (op === 'set') docs.set(path, structuredClone(data))
  if (op === 'update') { if (!docs.has(path)) throw new Error('invalid_argument'); merge(docs.get(path), data) }
  if (op === 'delete') docs.delete(path)
}
const mock = () => {
  const snap = (id, d) => ({ id, exists: d != null, data: () => d ?? undefined, metadata: { fromCache: false } })
  const col = (path, w) => ({
    where: (f, _o, v) => col(path, [f, v]), get: async () => ({ docs: (await window.__db('list', path, null, w)).map(d => snap(d.id, d.data)), metadata: { fromCache: false } }), onSnapshot: () => () => {},
    doc: id => ({ get: async () => snap(id, await window.__db('get', path + '/' + id)), set: d => window.__db('set', path + '/' + id, d), update: d => window.__db('update', path + '/' + id, d), delete: () => window.__db('delete', path + '/' + id) }),
  })
  window.claude = { use: async n => (n === 'db' ? { collection: p => col(p) } : n === 'user' ? { id: async () => 'u_123' } : n === 'downloads' ? { save: async f => { window.__saved = f.filename } } : null) }
}
const web = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'self'" }); s.end(readFileSync('dist-single/index.html')) })
await new Promise(r => web.listen(4174, '127.0.0.1', r))
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server'] })
const errs = []
const device = async () => { const c = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', timezoneId: 'Europe/London' }); const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && !/favicon/.test(m.text()) && errs.push(m.text())); await p.exposeFunction('__db', call); await p.addInitScript(mock); await p.goto('http://127.0.0.1:4174/'); await p.locator('.hero').waitFor(); return p }
const synced = p => p.locator('.status:visible', { hasText: 'Synced' }).waitFor({ timeout: 10000 })
try {
  const one = await device(); await synced(one)
  await one.getByRole('checkbox', { name: 'Bed made' }).click(); await one.getByRole('checkbox', { name: 'Fajr' }).click(); await one.waitForTimeout(1600); await synced(one)
  const two = await device(); await synced(two); await two.waitForTimeout(200)
  ok(await two.getByRole('checkbox', { name: 'Bed made' }).getAttribute('aria-checked') === 'true' && await two.locator('.stat b').first().innerText() === '5', 'claude: a second device sees the first one’s day')
  down = true; await two.getByRole('checkbox', { name: 'Room cleaned' }).click(); await two.waitForTimeout(2000); down = false
  await two.evaluate(() => dispatchEvent(new Event('focus'))); await two.waitForTimeout(800); await synced(two)
  await one.evaluate(() => dispatchEvent(new Event('focus'))); await one.waitForFunction(() => document.querySelector('.stat b').textContent === '15', null, { timeout: 8000 })
  ok(true, 'claude: an interrupted save is retried and reaches the other device')
  ok([...docs.keys()].every(k => k.startsWith('data/users/u_123/')), 'claude: everything is in the viewer’s own private area')
  const q = await one.locator('.quote blockquote').innerText(); await one.getByRole('button', { name: 'Randomise' }).click(); await one.waitForTimeout(80)
  ok(q.length > 10 && q !== await one.locator('.quote blockquote').innerText() && q === await two.locator('.quote blockquote').innerText(), 'claude: the daily quote matches on both devices, and randomise works')
  await one.evaluate(() => { location.hash = 'progress' }); await one.getByRole('heading', { name: 'Daily completion' }).waitFor({ timeout: 8000 })
  await one.evaluate(() => { location.hash = 'preferences' }); await one.getByRole('radio', { name: 'Your data' }).click(); await one.getByRole('button', { name: 'Save backup' }).click(); await one.getByText(/^Saved daily-backup/).waitFor()
  ok(true, 'claude: graphs and backup work in the single file')
  await one.getByRole('button', { name: 'Delete everything' }).click(); await one.getByLabel('Type DELETE').fill('DELETE'); await one.getByRole('button', { name: 'Delete for good' }).click(); await one.locator('.page').waitFor(); await one.waitForTimeout(500)
  ok(![...docs.values()].some(d => JSON.stringify(d).includes('habit_entries/')), 'claude: deleting everything clears the stored copy')
  ok(!errs.length, 'claude: no console errors under a strict content policy', errs.join(' | '))
} catch (e) { fails.push('crashed'); console.log(e, errs) } finally { await b.close(); web.close() }
console.log(`${pass} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0)
