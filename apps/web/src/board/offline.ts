import { savedReplica, type SavedReplica } from '@mirro/crdt'
import { resourceId } from '@mirro/shared'

export type Pending = SavedReplica['pending'][number][1]
const marker = 'offline-board'
export function offlineIdentity() {
  try {
    const board = resourceId.safeParse(
      new URLSearchParams(location.hash.slice(1)).get('board'),
    ).data
    if (!board) return
    const user = resourceId.safeParse(sessionStorage.getItem(marker + board)).data
    if (user) return { board, offlineUser: user }
  } catch {
    return
  }
}
export function remember(board: string, user: string) {
  sessionStorage.setItem(marker + board, user)
}
export function forgetBoards() {
  try {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith(marker)) sessionStorage.removeItem(key)
    sessionStorage.removeItem('replica-tab')
  } catch {
    // Browsers can disable both web storage and IndexedDB.
  }
}

let database: Promise<IDBDatabase> | undefined
function open() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('board-replicas', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('replicas')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return database
}

// Independent tabs must never replace each other's queues. A tab retains its ID on reload.
export class ReplicaCache {
  private readonly key: string
  constructor(scope: string) {
    const tab = sessionStorage.getItem('replica-tab') ?? crypto.randomUUID()
    sessionStorage.setItem('replica-tab', tab)
    this.key = JSON.stringify([scope, tab])
  }
  async read() {
    const db = await open()
    return new Promise<SavedReplica | undefined>((resolve, reject) => {
      const store = db.transaction('replicas').objectStore('replicas')
      const latest = store.get(this.key)
      latest.onerror = () => reject(latest.error)
      latest.onsuccess = () => {
        const generation: unknown = latest.result
        if (typeof generation !== 'number') return resolve(undefined)
        const row = store.get([this.key, generation])
        row.onsuccess = () => {
          const parsed = savedReplica.safeParse(row.result)
          if (!parsed.success || parsed.data.generation !== generation)
            return reject(new Error('Invalid local replica'))
          resolve(parsed.data)
        }
        row.onerror = () => reject(row.error)
      }
    })
  }
  async save(value: SavedReplica) {
    const db = await open()
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction('replicas', 'readwrite')
      const store = tx.objectStore('replicas')
      const pointer = store.get(this.key)
      pointer.onsuccess = () => {
        const previous: unknown = pointer.result
        if (typeof previous === 'number' && previous !== value.generation)
          store.delete([this.key, previous])
        store.put(value, [this.key, value.generation])
        store.put(value.generation, this.key)
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  }
  async discard() {
    const db = await open()
    const tx = db.transaction('replicas', 'readwrite')
    const store = tx.objectStore('replicas')
    store.delete(IDBKeyRange.bound([this.key, 0], [this.key, Number.MAX_SAFE_INTEGER]))
    store.delete(this.key)
    return new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  }
}

export async function prepareShell() {
  if (!('serviceWorker' in navigator) || navigator.onLine === false) return false
  await navigator.serviceWorker.register(import.meta.env.DEV ? '/offline.ts' : '/offline.js', {
    type: 'module',
  })
  const { active } = await navigator.serviceWorker.ready
  if (!active) return false
  const assets = performance
    .getEntriesByType('resource')
    .map((entry) => new URL(entry.name))
    .filter((url) => url.origin === location.origin)
    .map((url) => url.pathname + url.search)
  const channel = new MessageChannel()
  return new Promise<boolean>((resolve) => {
    channel.port1.onmessage = () => resolve(true)
    active.postMessage(assets, [channel.port2])
  })
}
