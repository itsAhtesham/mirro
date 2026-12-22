import { Rejected } from './failure.js'
import { Board, type Note, type Patch } from '@mirro/crdt'
import {
  appendBoardUpdate,
  loadHistory,
  readRole,
  StorageError,
  type Database,
} from '@mirro/database'
import { createHash } from 'node:crypto'

type Edit =
  | { kind: 'socket'; generation: number; data: Buffer }
  | { kind: 'create'; note: Note }
  | { kind: 'patch'; id: string; changes: Patch }

function keyFor(edit: Edit) {
  return createHash('sha256')
    .update(edit.kind === 'socket' ? edit.data : JSON.stringify(edit))
    .digest('hex')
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

  async function access(actorId: string) {
    const role = await readRole(db, boardId, actorId)
    if (!role) throw new StorageError('BOARD_EDIT_DENIED')
    return role === 'editor' || role === 'owner'
  }

  type Listener = (data: Buffer | null) => void
  const listeners = new Map<Listener, string>()
  async function broadcast(payload: Buffer) {
    await Promise.all(
      [...listeners].map(async ([send, actor]) => {
        try {
          await access(actor)
          send(payload)
        } catch {
          listeners.delete(send)
          send(null)
        }
      }),
    )
  }

  return {
    join(
      actor: string,
      send: Listener,
      ready: (state: Buffer, generation: number, editable: boolean) => void,
    ) {
      return serial(async () => {
        const editable = await access(actor)
        ready(Buffer.from(live.snapshot()), generation, editable)
        listeners.set(send, actor)
      })
    },
    leave(send: Listener) {
      listeners.delete(send)
    },
    read(actor: string) {
      return serial(async () => {
        await access(actor)
        return live.notes()
      })
    },
    write(actorId: string, operationId: string, edit: Edit) {
      return serial(async () => {
        if (!(await access(actorId))) throw new StorageError('BOARD_EDIT_DENIED')
        if (edit.kind === 'socket' && edit.generation !== generation)
          throw new StorageError('STALE_BOARD_REVISION')
        const requestKey = keyFor(edit)
        const prior = receipts.get(operationId)
        if (prior) {
          if (prior.actorId !== actorId || prior.kind !== edit.kind || prior.key !== requestKey) {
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
          if (edit.kind === 'patch' && !staged.notes().some((note) => note.id === edit.id))
            throw new Rejected(404, 'OBJECT_NOT_FOUND')
          payload = Buffer.from(
            edit.kind === 'create' ? staged.create(edit.note) : staged.patch(edit.id, edit.changes),
          )
          staged.notes()
        }
        head = await appendBoardUpdate(db, {
          boardId,
          actorId,
          operationId,
          generation,
          writerFence,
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
