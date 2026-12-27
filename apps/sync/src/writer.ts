import { canEdit, type Role } from '@mirro/shared'
import { Rejected } from './failure.js'
import { Board, InvalidPatch, type Note, type Patch } from '@mirro/crdt'
import {
  appendBoardUpdate,
  loadHistory,
  readRole,
  setBoardRole,
  resolveSession,
  StorageError,
  type Database,
} from '@mirro/database'
import { createHash } from 'node:crypto'

export interface Principal {
  userId: string
  sessionDigest: string | null
  expiresAt: Date | null
}

export type Listener = (
  data: Buffer | 'UNAUTHORIZED' | 'BOARD_EDIT_DENIED' | 'SYNC_UNAVAILABLE',
) => void

type Ready = (state: Buffer, generation: number, role: Role) => void

type Edit =
  | { kind: 'socket'; generation: number; data: Buffer }
  | { kind: 'create'; note: Note }
  | { kind: 'patch'; id: string; changes: Patch }

function fingerprintEdit(edit: Edit) {
  return createHash('sha256')
    .update(edit.kind === 'socket' ? edit.data : JSON.stringify(edit))
    .digest('hex')
}

// Before UUID normalization the original Yjs key was also part of the REST digest.
function matchesLegacyKey(board: Board, edit: Edit, key: string) {
  if (edit.kind === 'socket') return false
  const id = board.storedId(edit.kind === 'create' ? edit.note.id : edit.id)
  if (!id || id === id.toLowerCase()) return false
  const original =
    edit.kind === 'create' ? { ...edit, note: { ...edit.note, id } } : { ...edit, id }
  return fingerprintEdit(original) === key
}

export async function openWriter(db: Database, boardId: string) {
  const { board, log } = await loadHistory(db, boardId)
  const { generation, writerFence } = board
  let head = board.head
  let live = new Board()
  const receipts = new Map<string, { actorId: string; key: string; kind: string }>()
  for (const row of log) {
    live.apply(row.payload)
    if (row.requestKey)
      receipts.set(row.operationId, { actorId: row.actorId, key: row.requestKey, kind: row.origin })
  }
  live.notes()

  // One queue orders joins, REST reads and writes. A failed operation must release the next waiter.
  let tail = Promise.resolve()
  function serial<T>(work: () => Promise<T>) {
    const next = tail.then(work)
    tail = next.then(
      () => {},
      () => {},
    )
    return next
  }

  async function access(actor: Principal) {
    if (actor.sessionDigest !== null) {
      const session = await resolveSession(db, actor.sessionDigest)
      if (session?.userId !== actor.userId) throw new StorageError('UNAUTHORIZED')
    }
    const role = await readRole(db, boardId, actor.userId)
    if (!role) throw new StorageError('BOARD_EDIT_DENIED')
    return role
  }

  const listeners = new Map<Listener, { actor: Principal; ready: Ready }>()
  async function broadcast(payload: Buffer) {
    await Promise.all(
      [...listeners].map(async ([send, { actor }]) => {
        try {
          await access(actor)
          send(payload)
        } catch (error) {
          listeners.delete(send)
          send(
            error instanceof StorageError &&
              (error.code === 'BOARD_EDIT_DENIED' || error.code === 'UNAUTHORIZED')
              ? error.code
              : 'SYNC_UNAVAILABLE',
          )
        }
      }),
    )
  }

  return {
    join(actor: Principal, send: Listener, ready: Ready) {
      return serial(async () => {
        const role = await access(actor)
        ready(Buffer.from(live.snapshot()), generation, role)
        listeners.set(send, { actor, ready })
      })
    },
    changeRole(actor: Principal, target: string, role: Role) {
      return serial(async () => {
        if (!actor.sessionDigest) throw new StorageError('BOARD_EDIT_DENIED')
        await setBoardRole(
          db,
          boardId,
          { userId: actor.userId, sessionDigest: actor.sessionDigest },
          target,
          role,
        )
        // Order the new permission and committed state before any subsequent edit.
        for (const [send, subscriber] of listeners) {
          if (subscriber.actor.userId !== target) continue
          try {
            const current = await access(subscriber.actor)
            if (listeners.has(send))
              subscriber.ready(Buffer.from(live.snapshot()), generation, current)
          } catch (error) {
            listeners.delete(send)
            send(
              error instanceof StorageError && error.code === 'UNAUTHORIZED'
                ? 'UNAUTHORIZED'
                : 'SYNC_UNAVAILABLE',
            )
          }
        }
      })
    },
    leave(send: Listener) {
      listeners.delete(send)
    },
    read(actor: Principal) {
      return serial(async () => {
        await access(actor)
        return live.notes()
      })
    },
    write(actor: Principal, operationId: string, edit: Edit) {
      return serial(async () => {
        const actorId = actor.userId
        if (!canEdit(await access(actor))) throw new StorageError('BOARD_EDIT_DENIED')
        if (edit.kind === 'socket' && edit.generation !== generation)
          throw new StorageError('STALE_BOARD_REVISION')
        const requestKey = fingerprintEdit(edit)
        const prior = receipts.get(operationId)
        if (prior) {
          if (
            prior.actorId !== actorId ||
            prior.kind !== edit.kind ||
            (prior.key !== requestKey && !matchesLegacyKey(live, edit, prior.key))
          ) {
            throw new StorageError('DUPLICATE_OPERATION')
          }
          return
        }

        let staged: Board
        let payload: Buffer
        if (edit.kind === 'socket') {
          payload = edit.data
          try {
            staged = live.stage(payload)
          } catch {
            throw new Rejected(400, 'INVALID_UPDATE')
          }
        } else {
          staged = new Board()
          staged.apply(live.snapshot())
          if (edit.kind === 'patch' && !staged.storedId(edit.id))
            throw new Rejected(404, 'OBJECT_NOT_FOUND')
          try {
            payload = Buffer.from(
              edit.kind === 'create'
                ? staged.create(edit.note)
                : staged.patch(edit.id, edit.changes),
            )
          } catch (error) {
            if (error instanceof InvalidPatch) throw new Rejected(400, 'INVALID_PATCH')
            throw error
          }
          staged.notes()
        }
        head = await appendBoardUpdate(db, {
          boardId,
          actorId,
          operationId,
          generation,
          writerFence,
          sessionDigest: actor.sessionDigest,
          expectedHead: head,
          payload,
          origin: edit.kind,
          requestKey,
        })
        live = staged
        receipts.set(operationId, { actorId, key: requestKey, kind: edit.kind })
        await broadcast(payload)
      })
    },
  }
}

export type Writer = Awaited<ReturnType<typeof openWriter>>
