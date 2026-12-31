import { useState } from 'react'
import { session, setDeviceOnly } from '../data/session'
import { MedalCoin, Wordmark } from '../ui/art'

const plain = (m: string) =>
  /invalid login/i.test(m) ? 'That email and password don’t match an account.'
  : /not confirmed/i.test(m) ? 'Confirm your email first. Check your inbox for the link.'
  : /already registered/i.test(m) ? 'There’s already an account with that email. Sign in instead.'
  : /fetch|network|load failed/i.test(m) ? 'Can’t reach the server. Check your connection and try again.' : m

export function SignIn() {
  const [view, setView] = useState<'in' | 'up' | 'forgot'>('in')
  const [email, setEmail] = useState(''), [password, setPassword] = useState('')
  const [err, setErr] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const recovering = session.mode === 'newpassword'
  const here = location.origin + location.pathname
  const swap = (v: typeof view) => { setView(v); setErr(''); setMsg('') }
  const submit = async () => {
    const auth = session.db!.auth
    setBusy(true); setErr(''); setMsg('')
    try {
      if ((recovering || view === 'up') && password.length < 8) throw new Error('Use at least 8 characters for the password.')
      if (recovering) { const { error } = await auth.updateUser({ password }); if (error) throw error; session.done(); return }
      if (view === 'forgot') { const { error } = await auth.resetPasswordForEmail(email.trim(), { redirectTo: here }); if (error) throw error; setMsg('If there’s an account for that email, a reset link is on its way.') }
      else if (view === 'up') {
        const { data, error } = await auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: here } })
        if (error) throw error
        if (data.session) await session.enter(data.session.user)
        else { swap('in'); setMsg('Almost there. Open the link we emailed you, then sign in here.') }
      } else { const { data, error } = await auth.signInWithPassword({ email: email.trim(), password }); if (error) throw error; await session.enter(data.user) }
    } catch (e) { setErr(plain((e as Error).message)) } finally { setBusy(false) }
  }
  return (
    <main className="signin">
      <MedalCoin level={2} size={96} /><Wordmark /><p className="muted">Every day counts.</p>
      <form className="form panel pad" onSubmit={e => { e.preventDefault(); void submit() }}>
        <h1>{recovering ? 'Choose a new password' : view === 'in' ? 'Sign in' : view === 'up' ? 'Create your account' : 'Reset your password'}</h1>
        {err && <p className="err" role="alert">{err}</p>}{msg && <p role="status">{msg}</p>}
        {!recovering && <label>Email<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>}
        {view !== 'forgot' && <label>Password<input type="password" required autoComplete={view === 'in' && !recovering ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} /></label>}
        <button className="btn primary" disabled={busy}>{busy ? 'One moment' : recovering ? 'Save password' : view === 'in' ? 'Sign in' : view === 'up' ? 'Create account' : 'Send reset link'}</button>
        {!recovering && <div className="swap">{view !== 'in' && <button type="button" className="link" onClick={() => swap('in')}>Sign in</button>}{view !== 'up' && <button type="button" className="link" onClick={() => swap('up')}>Create an account</button>}{view === 'in' && <button type="button" className="link" onClick={() => swap('forgot')}>Forgotten password</button>}</div>}
      </form>
      {!recovering && <button className="link" onClick={() => { setDeviceOnly(true); void session.useDevice() }}>Use on this device only, without an account</button>}
    </main>
  )
}
