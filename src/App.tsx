import { CalendarDays, ChartNoAxesColumn, CircleAlert, CircleCheck, CloudOff, HardDrive, RefreshCw, Settings as Cog, SquareCheckBig, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { onCelebrate, type Celebration } from './data/actions'
import { inClaude } from './data/claude'
import { store } from './data/store'
import { addDays } from './lib/dates'
import { BADGES, DAYS_AHEAD } from './lib/defaults'
import { MEDALS } from './lib/engine'
import { History, OtherDay } from './pages/History'
import { Settings } from './pages/Settings'
import { SignIn } from './pages/SignIn'
import { Today } from './pages/Today'
import { MedalCoin, Wordmark } from './ui/art'
import { useSession, useStore, useSync, useToday } from './ui/hooks'
import { Icon } from './ui/icons'
import { useRoute } from './ui/route'

const Progress = lazy(() => import('./pages/Progress'))
const NAV = [['today', 'Today', SquareCheckBig], ['progress', 'Progress', ChartNoAxesColumn], ['history', 'History', CalendarDays], ['preferences', 'Settings', Cog]] as const

export function App() {
  const s = useSession()
  if (s.mode === 'loading') return <div className="loading" role="status"><Wordmark /><span>Opening your day</span></div>
  if (s.mode !== 'ready') return <SignIn />
  return <Main />
}

function useTheme() {
  const { theme, accent } = store.settings
  useEffect(() => {
    const q = matchMedia('(prefers-color-scheme: light)')
    const set = () => {
      const light = theme === 'light' || (theme === 'system' && q.matches)
      const r = document.documentElement
      r.dataset.mode = light ? 'light' : 'dark'
      r.dataset.accent = accent
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#f1f1ef' : '#131415')
      try { localStorage.setItem('daily-mode', light ? 'light' : 'dark') } catch { /* fine */ }
    }
    set()
    q.addEventListener('change', set)
    return () => q.removeEventListener('change', set)
  }, [theme, accent])
}

function Main() {
  useStore()
  useTheme()
  const today = useToday()
  const route = useRoute()
  const at = route.page === 'day' ? 'today' : route.page
  return (
    <div className="app">
      <nav className="nav" aria-label="Main">
        <a href="#today" className="brand" aria-label="DAILY."><Wordmark /></a>
        {NAV.map(([id, label, I]) => <a key={id} href={'#' + id} aria-current={at === id ? 'page' : undefined} onClick={() => window.scrollTo(0, 0)}><I size={22} strokeWidth={1.75} aria-hidden />{label}</a>)}
        <Status />
      </nav>
      <div className="topbar"><Wordmark /><Status /></div>
      <main>
        {store.saveError && <p className="notice bad" role="alert"><CircleAlert size={18} />This device couldn’t save your last change, often because storage is full. Free some space, then make the change again.</p>}
        {!store.durable && !inClaude() && <p className="notice bad" role="alert"><CircleAlert size={18} />This browser window can’t store anything, so entries will be lost when you close it. Private browsing is the usual reason.</p>}
        {route.page === 'today' && <Today date={today} />}
        {route.page === 'day' && (route.date === today || route.date > addDays(today, DAYS_AHEAD) ? <Today date={today} /> : <OtherDay date={route.date} today={today} />)}
        {route.page === 'history' && <History today={today} />}
        {route.page === 'preferences' && <Settings />}
        {route.page === 'progress' && <Suspense fallback={<div className="page"><h1>Progress</h1><div className="skeleton" role="status" aria-label="Loading graphs" /></div>}><Progress today={today} /></Suspense>}
      </main>
      <Celebrate />
    </div>
  )
}

/** A quiet word on whether entries are safe, and the profile icon. */
function Status() {
  const sync = useSync()
  const [I, text] = sync.state === 'off' ? [HardDrive, 'On this device'] : sync.state === 'synced' ? [CircleCheck, 'Synced']
    : sync.state === 'offline' ? [CloudOff, 'Offline, saved here'] : sync.state === 'error' ? [CircleAlert, 'Sync problem'] : [RefreshCw, 'Syncing']
  return <a className={`status ${sync.state}`} href="#preferences" onClick={() => { try { localStorage.setItem('daily-ui:part', '"account"') } catch { /* fine */ } }}><I size={15} aria-hidden /><span role="status">{text}</span><span className="avatar"><Icon name={store.settings.avatar} size={17} /></span></a>
}

function Celebrate() {
  const [queue, setQueue] = useState<Celebration[]>([])
  const now = queue[0]
  useEffect(() => { onCelebrate(c => setQueue(q => [...q, c])); return () => onCelebrate(() => {}) }, [])
  useEffect(() => {
    if (!now) return
    const t = setTimeout(() => setQueue(q => q.slice(1)), now.type === 'medal' ? 7000 : 5000)
    return () => clearTimeout(t)
  }, [now])
  if (!now) return null
  const badge = now.type === 'badge' ? BADGES.find(b => b.key === now.key) : null
  return (
    <div className={`cheer ${now.type}`} role="status" key={now.type === 'medal' ? 'm' + now.level : now.key}>
      {now.type === 'medal' ? <span className="flip"><MedalCoin level={now.level} size={84} /></span> : <span className="seal"><Icon name={badge?.icon ?? 'Star'} size={22} /></span>}
      <span className="grow"><b>{now.type === 'medal' ? `${MEDALS[now.level]} medal` : badge?.name}</b><small>{now.type === 'medal' ? `${store.settings.medals[now.level].toLocaleString('en-GB')} XP reached` : badge?.rule(store.settings.badges[now.key])}</small></span>
      <button className="icon-btn" aria-label="Dismiss" onClick={() => setQueue(q => q.slice(1))}><X size={18} /></button>
    </div>
  )
}
