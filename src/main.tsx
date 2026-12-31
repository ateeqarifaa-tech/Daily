import '@fontsource-variable/hanken-grotesk/wght.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { inClaude } from './data/claude'
import { session } from './data/session'
import { watchConnection } from './data/sync'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
void session.boot()
watchConnection()
// Ask the browser not to clear our storage when space runs low.
void navigator.storage?.persist?.().catch(() => {})
if (import.meta.env.PROD && !inClaude() && 'serviceWorker' in navigator && import.meta.env.MODE !== 'single') {
  void navigator.serviceWorker.register('./sw.js').catch(() => {})
}
