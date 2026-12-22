import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { noteInput, notePatch, objectId, operationId, role } from '@mirro/crdt'
import { fixture, type Database } from '@mirro/database'
import { openWriter } from './writer.js'
import { sockets } from './sockets.js'
import { Rejected, failure } from './failure.js'

export async function installDemo(app: FastifyInstance, db: Database) {
  const { boardId, members } = fixture(1)
  const writer = await openWriter(db, boardId)
  const tokens = members.map((member) => ({ ...member, token: randomUUID() }))
  function identify(token: string | undefined) {
    const actor = tokens.find((member) => member.token === token)
    if (!actor) throw new Rejected(401, 'UNAUTHORIZED')
    return actor.userId
  }
  app.setErrorHandler((error, _req, reply) => {
    const issue = failure(error)
    return reply.code(issue.status).send({ error: issue.code })
  })
  app.post('/api/demo/session', async (req) => {
    const choice = role.safeParse(req.body)
    const actor = tokens.find((member) => member.role === choice.data)
    if (!actor) throw new Rejected(400, 'INVALID_ROLE')
    return { board: boardId, token: actor.token }
  })
  const objects = `/api/boards/${boardId}/objects`
  const auth = (header: string | undefined) =>
    identify(header?.startsWith('Bearer ') ? header.slice(7) : undefined)
  function operation(value: unknown) {
    const id = operationId.safeParse(value ?? randomUUID())
    if (!id.success) throw new Rejected(400, 'INVALID_ID')
    return id.data
  }
  app.get(objects, async (req) => ({ objects: await writer.read(auth(req.headers.authorization)) }))
  app.post(objects, async (req) => {
    const actor = auth(req.headers.authorization)
    const id = operation(req.headers['idempotency-key'])
    const note = noteInput.safeParse(req.body)
    if (!note.success) throw new Rejected(400, 'INVALID_NOTE')
    await writer.write(actor, id, { kind: 'create', note: { id, ...note.data } })
    return { id }
  })
  app.patch<{ Params: { id: string } }>(objects + '/:id', async (req) => {
    const actor = auth(req.headers.authorization)
    const id = operation(req.headers['idempotency-key'])
    const target = objectId.safeParse(req.params.id)
    if (!target.success) throw new Rejected(400, 'INVALID_ID')
    const changes = notePatch.safeParse(req.body)
    if (!changes.success) throw new Rejected(400, 'INVALID_PATCH')
    await writer.write(actor, id, { kind: 'patch', id: target.data, changes: changes.data })
    return { id: target.data }
  })
  sockets(app, writer, `/sync/${boardId}`, identify)
}
