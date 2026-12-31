/**
 * A real, local Supabase: PostgreSQL + PostgREST + Supabase Auth behind one address, loaded with this
 * project's migration. Needs the two server binaries; see README, "Tests".
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, chmodSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PG = process.env.PG_BIN ?? '/usr/lib/postgresql/16/bin'
const REST = process.env.POSTGREST ?? '/home/claude/stack/bin/postgrest'
const AUTH = process.env.SUPABASE_AUTH ?? '/home/claude/stack/authx'
const secret = randomBytes(32).toString('hex')
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
export const sign = claims => { const h = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ exp: Math.floor(Date.now() / 1000) + 9e5, ...claims }); return h + '.' + createHmac('sha256', secret).update(h).digest('base64url') }
export const anonKey = sign({ role: 'anon' })

export async function startStack({ port = 54321 } = {}) {
  const root = process.getuid() === 0
  const dir = mkdtempSync(join(tmpdir(), 'daily-pg-'))
  chmodSync(dir, 0o777)
  const as = (bin, args) => (root ? ['runuser', ['-u', 'postgres', '--', join(PG, bin), ...args]] : [join(PG, bin), args])
  const pgPort = port + 1, restPort = port + 2, authPort = port + 3
  execFileSync(...as('initdb', ['-D', dir + '/db', '-U', 'postgres', '-A', 'trust']), { stdio: 'ignore' })
  execFileSync(...as('pg_ctl', ['-D', dir + '/db', '-o', `-p ${pgPort} -k ${dir}`, '-l', dir + '/log', '-w', 'start']), { stdio: 'ignore' })
  const sql = (q, user = 'postgres') => execFileSync('psql', ['-h', '127.0.0.1', '-p', String(pgPort), '-U', user, '-v', 'ON_ERROR_STOP=1', '-qtA', '-d', 'postgres'], { input: q, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  // What a hosted Supabase project already has before any migration runs.
  sql(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;
    create role supabase_auth_admin login createrole noinherit; create schema auth authorization supabase_auth_admin;
    alter role supabase_auth_admin set search_path = auth; grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    grant all on database postgres to supabase_auth_admin;`)
  const kids = []
  const run = (cmd, args, env, cwd) => { const p = spawn(cmd, args, { env: { PATH: process.env.PATH, ...env }, cwd, stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; p.stdout.on('data', d => (log += d)); p.stderr.on('data', d => (log += d)); kids.push(p); return () => log }
  const authLog = run(join(AUTH, 'auth'), [], {
    GOTRUE_DB_DRIVER: 'postgres', DATABASE_URL: `postgres://supabase_auth_admin@127.0.0.1:${pgPort}/postgres`, GOTRUE_API_HOST: '127.0.0.1', PORT: String(authPort),
    API_EXTERNAL_URL: `http://127.0.0.1:${port}`, GOTRUE_SITE_URL: 'http://127.0.0.1:4173', GOTRUE_JWT_SECRET: secret, GOTRUE_JWT_EXP: '3600', GOTRUE_JWT_AUD: 'authenticated',
    GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated', GOTRUE_MAILER_AUTOCONFIRM: 'true', GOTRUE_DISABLE_SIGNUP: 'false', GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true', GOTRUE_DB_MIGRATIONS_PATH: join(AUTH, 'migrations'),
  }, AUTH)
  const up = async (url, what, log) => { for (let i = 0; i < 150; i++) { try { if ((await fetch(url)).status < 500) return } catch { /* not yet */ } await new Promise(r => setTimeout(r, 200)) } throw new Error(what + ' did not start\n' + log().slice(-3000)) }
  await up(`http://127.0.0.1:${authPort}/health`, 'Auth', authLog)
  sql(`create or replace function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
    grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;`)
  const mig = new URL('../../supabase/migrations/', import.meta.url)
  for (const f of readdirSync(mig).sort()) sql(readFileSync(new URL(f, mig), 'utf8'))
  const restLog = run(REST, [], { PGRST_DB_URI: `postgres://authenticator@127.0.0.1:${pgPort}/postgres`, PGRST_DB_SCHEMAS: 'public', PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: secret, PGRST_SERVER_PORT: String(restPort), PGRST_SERVER_HOST: '127.0.0.1', PGRST_DB_MAX_ROWS: '1000' })
  await up(`http://127.0.0.1:${restPort}/`, 'PostgREST', restLog)
  const gate = http.createServer((q, s) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': q.headers['access-control-request-headers'] ?? '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE', 'access-control-expose-headers': '*' }
    if (q.method === 'OPTIONS') { s.writeHead(204, cors); return s.end() }
    const auth = q.url.startsWith('/auth/v1'), to = auth ? authPort : restPort
    const headers = { ...q.headers, host: '127.0.0.1' }
    delete headers.origin
    const r = http.request({ host: '127.0.0.1', port: to, method: q.method, path: q.url.replace(/^\/(auth|rest)\/v1/, '') || '/', headers }, x => { const h = Object.fromEntries(Object.entries(x.headers).filter(([k]) => !k.startsWith('access-control'))); s.writeHead(x.statusCode, { ...h, ...cors }); x.pipe(s) })
    r.on('error', () => { s.writeHead(502, cors); s.end() })
    q.pipe(r)
  })
  await new Promise(r => gate.listen(port, '127.0.0.1', r))
  return {
    url: `http://127.0.0.1:${port}`, anonKey, sql,
    async stop() { gate.closeAllConnections(); gate.close(); for (const k of kids) k.kill(); try { execFileSync(...as('pg_ctl', ['-D', dir + '/db', '-m', 'immediate', 'stop']), { stdio: 'ignore' }) } catch { /* gone */ } },
  }
}
