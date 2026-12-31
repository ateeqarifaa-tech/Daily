/* Offline support. The build fills in VERSION and FILES. Your records are never stored here: they live in IndexedDB. */
const VERSION = '__VERSION__'
const FILES = __FILES__
const CACHE = 'daily-' + VERSION

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()))
})
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = (await caches.keys()).filter(k => k.startsWith('daily-') && k !== CACHE)
    // Keep one previous version, so a page that is still open can finish loading its parts.
    await Promise.all(keys.slice(0, -1).map(k => caches.delete(k)))
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return
  if (e.request.mode === 'navigate') {
    // Newest version when online; the saved copy when offline or slow.
    e.respondWith((async () => {
      const saved = await caches.match('./index.html')
      try {
        const fresh = await fetch(e.request, { signal: AbortSignal.timeout(saved ? 3000 : 30000) })
        return fresh.ok || !saved ? fresh : saved
      } catch (err) { if (saved) return saved; throw err }
    })())
    return
  }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)))
})
self.addEventListener('notificationclick', e => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(w => (w[0] ? w[0].focus() : self.clients.openWindow('./'))))
})
