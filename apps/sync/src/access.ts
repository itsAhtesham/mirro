import { digestToken, readRole, resolveSession, type Database } from '@mirro/database'
import { sessionToken, evalToken } from '@mirro/shared'
import { objectId } from '@mirro/crdt'
import { Rejected } from './failure.js'
import { openWriter, type Principal, type Writer } from './writer.js'

export type Authorize = (
  board: string,
  token: string | undefined,
) => Promise<{ actor: Principal; writer: Writer }>

export function accountAccess(
  db: Database,
  evaluation = false,
  getWriter = writerRegistry(db),
): Authorize {
  return async (board, token) => {
    const parsed = (evaluation ? sessionToken.or(evalToken) : sessionToken).safeParse(token)
    if (!parsed.success) throw new Rejected(401, 'UNAUTHORIZED')
    const sessionDigest = digestToken(parsed.data)
    const session = await resolveSession(db, sessionDigest)
    if (!session) throw new Rejected(401, 'UNAUTHORIZED')
    const id = objectId.safeParse(board)
    if (!id.success || !(await readRole(db, id.data, session.userId)))
      throw new Rejected(403, 'BOARD_EDIT_DENIED')
    return {
      actor: { ...session, sessionDigest, evaluation: parsed.data.startsWith('eval_') },
      writer: await getWriter(id.data),
    }
  }
}

// Internal completions and authenticated joins share one queue and broadcast room.
export function writerRegistry(db: Database) {
  const writers = new Map<string, Promise<Writer>>()
  return async function getWriter(boardId: string) {
    // Concurrent first joins must share the same writer, including during replay.
    const previous = writers.get(boardId)
    if (previous && (await previous).retired && writers.get(boardId) === previous)
      writers.delete(boardId)
    let writer = writers.get(boardId)
    if (!writer) {
      writer = openWriter(db, boardId).catch((error: unknown) => {
        writers.delete(boardId)
        throw error
      })
      writers.set(boardId, writer)
    }
    return writer
  }
}
