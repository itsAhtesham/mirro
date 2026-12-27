/// <reference lib="webworker" />
// Only the application shell is shared. Board snapshots live in user-scoped IndexedDB.
export {}
declare const self: ServiceWorkerGlobalScope
const shell = 'board-shell-v1'
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('message', (event) => {
  const paths: unknown = event.data
  if (!Array.isArray(paths)) return
  const urls = paths.filter(
    (path: unknown): path is string =>
      typeof path === 'string' &&
      /^\/(assets|src|node_modules|@vite|@react-refresh|@fs|@id)\b/.test(path) &&
      new URL(path, self.location.origin).pathname === path.split('?')[0],
  )
  event.waitUntil(
    (async () => {
      const cache = await caches.open(shell)
      await cache.addAll(['/', ...new Set(urls)])
      event.ports[0]?.postMessage(true)
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  const navigation = request.mode === 'navigate' && url.pathname === '/'
  if (!navigation && !['script', 'style', 'font'].includes(request.destination)) return
  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await (
        await caches.open(shell)
      ).match(navigation ? '/' : request, { ignoreVary: true })
      return cached ?? Response.error()
    }),
  )
})
