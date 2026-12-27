import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { demoRole } from '@mirro/shared'
import { fixture, type Database } from '@mirro/database'
import { openWriter } from './writer.js'
import type { Authorize } from './access.js'
import { Rejected } from './failure.js'

export async function installDemo(app: FastifyInstance, db: Database): Promise<Authorize> {
  const { boardId, members } = fixture(1)
  let writer = await openWriter(db, boardId)
  let replacement: Promise<typeof writer> | undefined
  const tokens = members.map((member) => ({ ...member, token: randomUUID() }))
  app.post('/api/demo/session', async (req) => {
    const choice = demoRole.safeParse(req.body)
    const actor = tokens.find((member) => member.role === choice.data)
    if (!actor) throw new Rejected(400, 'INVALID_ROLE')
    return { board: boardId, token: actor.token }
  })
  return async (board, token) => {
    const member = tokens.find((entry) => entry.token === token)
    if (!member || board !== boardId) throw new Rejected(401, 'UNAUTHORIZED')
    if (writer.retired) {
      replacement ??= openWriter(db, boardId).finally(() => {
        replacement = undefined
      })
      writer = await replacement
    }
    return {
      writer,
      actor: {
        displayName: member.role,
        userId: member.userId,
        sessionDigest: null,
        expiresAt: null,
      },
    }
  }
}
