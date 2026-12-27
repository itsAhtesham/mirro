import {
  jobData,
  validateOutput,
  type AIRequest,
  canEdit,
  type Role,
  type CommentInput,
} from '@mirro/shared'
import { Rejected } from './failure.js'
import { Board, InvalidPatch, type Note, type Patch } from '@mirro/crdt'
import {
  enqueueAI,
  getAIJob,
  loadAIJob,
  sharedAction,
  failApplication,
  changeAIJob,
  type AICommit,
  appendBoardUpdate,
  compactBoard,
  createThread,
  listVersions,
  saveVersion,
  restoreVersion,
  versionData,
  loadHistory,
  readRole,
  setBoardRole,
  resolveSession,
  StorageError,
  type Database,
} from '@mirro/database'
import { captureInput, layout, inverse, stageAction } from './ai-layout.js'
import { randomUUID, createHash } from 'node:crypto'

export interface Principal {
  displayName?: string
  evaluation?: boolean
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
  async function replay() {
    const { board, log, snapshot } = await loadHistory(db, boardId)
    const doc = new Board()
    if (snapshot) doc.apply(snapshot.payload)
    for (const row of log) doc.apply(row.payload)
    doc.notes()
    return { doc, board }
  }
  const initial = await replay()
  let { generation, writerFence, head } = initial.board
  let live = initial.doc
  let retired = false
  const revision = () => ({ generation, writerFence, head })
  // Existing subscribers must rejoin before receiving deltas from a new baseline.
  function disconnect() {
    for (const send of listeners.keys()) send('SYNC_UNAVAILABLE')
    listeners.clear()
  }
  function verify(current: { generation: number; writerFence: number } | undefined) {
    if (!current || current.generation !== generation || current.writerFence !== writerFence) {
      retired = true
      disconnect()
      throw new StorageError('STALE_BOARD_REVISION')
    }
  }
  async function refresh() {
    if (retired) throw new StorageError('STALE_BOARD_REVISION')
    const current = await db.query.boards.findFirst({
      where: (table, { eq }) => eq(table.id, boardId),
      columns: { generation: true, writerFence: true, head: true },
    })
    verify(current)
    if (current?.head === head) return
    const updated = await replay()
    verify(updated.board)
    head = updated.board.head
    live = updated.doc
    disconnect()
  }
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
    get retired() {
      return retired
    },
    checkAccess: access,
    join(actor: Principal, send: Listener, ready: Ready) {
      return serial(async () => {
        const role = await access(actor)
        await refresh()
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
        await refresh()
        return live.notes()
      })
    },
    startThread(actor: Principal, input: CommentInput & { objectId: string }) {
      return serial(async () => {
        if (!actor.sessionDigest || (await access(actor)) === 'viewer')
          throw new StorageError('BOARD_EDIT_DENIED')
        await refresh()
        const note = live.notes().find((item) => item.id === input.objectId)
        const anchor = note && {
          objectId: note.id,
          objectType: note.type,
          x: Math.round(note.x),
          y: Math.round(note.y),
        }
        return createThread(
          db,
          { userId: actor.userId, sessionDigest: actor.sessionDigest },
          boardId,
          revision(),
          input,
          anchor,
        )
      })
    },
    enqueue(actor: Principal, input: AIRequest) {
      return serial(async () => {
        if (!actor.sessionDigest || !canEdit(await access(actor)))
          throw new StorageError('BOARD_EDIT_DENIED')
        await refresh()
        return enqueueAI(
          db,
          boardId,
          { userId: actor.userId, sessionDigest: actor.sessionDigest },
          revision(),
          captureInput(live.notes(), input),
        )
      })
    },
    control(actor: Principal, id: string, command: 'cancel' | 'retry') {
      return serial(async () => {
        if (!actor.sessionDigest || !canEdit(await access(actor)))
          throw new StorageError('BOARD_EDIT_DENIED')
        return changeAIJob(
          db,
          boardId,
          { userId: actor.userId, sessionDigest: actor.sessionDigest },
          id,
          command,
        )
      })
    },
    applyAI(id: string) {
      return serial(async () => {
        await refresh()
        const job = await loadAIJob(db, boardId, id)
        if (job.status !== 'applying') return
        try {
          const actor = {
            userId: job.requesterId,
            sessionDigest: job.sessionDigest,
            expiresAt: null,
          }
          if (!canEdit(await access(actor))) throw new StorageError('BOARD_EDIT_DENIED')
          if (job.generation !== generation)
            return await failApplication(db, id, 'stale', 'BOARD_RESTORED')
          const input = jobData.parse(job.input)
          const notes = live.notes()
          if (captureInput(notes, input.request).fingerprint !== input.fingerprint)
            return await failApplication(db, id, 'stale', 'INPUT_CHANGED')
          let staged: ReturnType<typeof stageAction>
          try {
            const result = validateOutput(input.request.kind, job.output, input.sources)
            staged = stageAction(live, layout(notes, input, result))
          } catch {
            return await failApplication(db, id, 'failed', 'LAYOUT_LIMIT')
          }
          const moved = new Set(input.request.kind === 'cluster' ? input.request.ids : [])
          const before = notes.filter((note) => moved.has(note.id))
          await publishAI(actor, { id, before, after: staged.after }, staged)
        } catch (reason) {
          if (reason instanceof Rejected) return failApplication(db, id, 'stale', 'INPUT_CHANGED')
          if (reason instanceof StorageError) {
            if (reason.code === 'STALE_BOARD_REVISION') return
            if (reason.code === 'AI_CANCELLED') return
            return failApplication(db, id, 'failed', reason.code)
          }
          throw reason
        }
      })
    },
    undoAI(actor: Principal, id: string) {
      return serial(async () => {
        if (!actor.sessionDigest || !canEdit(await access(actor)))
          throw new StorageError('BOARD_EDIT_DENIED')
        await refresh()
        const job = await loadAIJob(db, boardId, id)
        if (job.status !== 'completed' || job.generation !== generation)
          throw new StorageError('AI_CONFLICT')
        const action = await sharedAction(db, id)
        if (!action.reversedAt) {
          const changes = inverse(live.notes(), action.before, action.after)
          await publishAI(actor, { undo: id }, stageAction(live, changes))
        }
        return getAIJob(db, actor.userId, id)
      })
    },
    versions(actor: Principal) {
      return serial(async () => {
        await access(actor)
        return listVersions(db, boardId)
      })
    },
    preview(actor: Principal, id: string) {
      return serial(async () => {
        await access(actor)
        const preview = new Board()
        preview.apply(await versionData(db, boardId, id))
        return preview.notes()
      })
    },
    save(actor: Principal, label: string) {
      return serial(async () => {
        if (!canEdit(await access(actor))) throw new StorageError('BOARD_EDIT_DENIED')
        await refresh()
        return saveVersion(db, boardId, actor, revision(), Buffer.from(live.snapshot()), label)
      })
    },
    restore(actor: Principal, id: string) {
      return serial(async () => {
        if ((await access(actor)) !== 'owner') throw new StorageError('BOARD_EDIT_DENIED')
        await refresh()
        const { next, payload } = await restoreVersion(
          db,
          boardId,
          actor,
          revision(),
          Buffer.from(live.snapshot()),
          id,
        )
        generation = next.generation
        writerFence = next.writerFence
        head = next.head
        live = new Board()
        live.apply(payload)
        disconnect()
        return { generation }
      })
    },
    write(actor: Principal, operationId: string, edit: Edit, expectedGeneration?: number) {
      return serial(async () => {
        if (!canEdit(await access(actor))) throw new StorageError('BOARD_EDIT_DENIED')
        for (let attempt = 0; ; attempt++) {
          try {
            await refresh()
            if (expectedGeneration !== undefined && expectedGeneration !== generation)
              throw new StorageError('STALE_BOARD_REVISION')
            return await commit(actor, operationId, edit)
          } catch (error) {
            if (
              attempt ||
              !(error instanceof StorageError) ||
              error.code !== 'STALE_BOARD_REVISION'
            )
              throw error
            // Discard the staged copy. An intervening append requires fresh validation.
          }
        }
      })
    },
  }
  async function commit(actor: Principal, operationId: string, edit: Edit) {
    const actorId = actor.userId
    if (edit.kind === 'socket' && edit.generation !== generation)
      throw new StorageError('STALE_BOARD_REVISION')
    const requestKey = fingerprintEdit(edit)
    const prior = await db.query.receipts.findFirst({
      where: (t, { and, eq }) => and(eq(t.boardId, boardId), eq(t.operationId, operationId)),
    })
    if (prior) {
      if (
        prior.actorId !== actorId ||
        prior.generation !== generation ||
        prior.origin !== edit.kind ||
        !prior.requestKey ||
        (prior.requestKey !== requestKey && !matchesLegacyKey(live, edit, prior.requestKey))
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
          edit.kind === 'create' ? staged.create(edit.note) : staged.patch(edit.id, edit.changes),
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
    await publishCommit(staged, payload)
  }

  async function publishAI(
    actor: Principal,
    ai: AICommit,
    { staged, payload }: ReturnType<typeof stageAction>,
  ) {
    const undo = 'undo' in ai
    head = await appendBoardUpdate(db, {
      boardId,
      actorId: actor.userId,
      sessionDigest: actor.sessionDigest,
      generation,
      writerFence,
      expectedHead: head,
      payload,
      operationId: undo ? randomUUID() : ai.id,
      origin: undo ? 'ai-undo' : 'ai',
      requestKey: undo ? ai.undo : ai.id,
      ai,
    })
    await publishCommit(staged, payload)
  }
  async function publishCommit(staged: Board, payload: Buffer) {
    live = staged
    await broadcast(payload)
    if (head % 32 === 0) {
      // Checkpoint failures cannot revoke an already committed and broadcast append.
      try {
        await compactBoard(db, boardId, revision(), Buffer.from(live.snapshot()))
      } catch {
        console.warn('Board checkpoint deferred', boardId, head)
      }
    }
  }
}

export type Writer = Awaited<ReturnType<typeof openWriter>>
