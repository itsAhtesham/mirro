import { changeRole, resourceId } from '@mirro/shared'
import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { noteInput, notePatch, objectId, operationId } from '@mirro/crdt'
import type { Authorize } from './access.js'
import { Rejected, failure } from './failure.js'
import { sockets } from './sockets.js'

export function installBoards(app: FastifyInstance, authorize: Authorize, origin: string) {
  app.setErrorHandler((error, _req, reply) => {
    const issue = failure(error)
    return reply.code(issue.status).send({ error: issue.code })
  })
  const objects = '/api/boards/:board/objects'
  type BoardRoute = { Params: { board: string } }
  const auth = (board: string, header: string | undefined) =>
    authorize(board, /^Bearer (\S+)$/i.exec(header ?? '')?.[1])
  function operation(value: unknown) {
    const id = operationId.safeParse(value ?? randomUUID())
    if (!id.success) throw new Rejected(400, 'INVALID_ID')
    return id.data
  }
  app.get<BoardRoute>(objects, async (req) => {
    const { writer, actor } = await auth(req.params.board, req.headers.authorization)
    return { objects: await writer.read(actor) }
  })
  app.post<BoardRoute>(objects, async (req) => {
    const { writer, actor } = await auth(req.params.board, req.headers.authorization)
    const id = operation(req.headers['idempotency-key'])
    const note = noteInput.safeParse(req.body)
    if (!note.success) throw new Rejected(400, 'INVALID_NOTE')
    await writer.write(actor, id, { kind: 'create', note: { id, ...note.data } })
    return { id }
  })
  app.patch<{ Params: { board: string; id: string } }>(objects + '/:id', async (req) => {
    const { writer, actor } = await auth(req.params.board, req.headers.authorization)
    const id = operation(req.headers['idempotency-key'])
    const target = objectId.safeParse(req.params.id)
    if (!target.success) throw new Rejected(400, 'INVALID_ID')
    const changes = notePatch.safeParse(req.body)
    if (!changes.success) throw new Rejected(400, 'INVALID_PATCH')
    await writer.write(actor, id, { kind: 'patch', id: target.data, changes: changes.data })
    return { id: target.data }
  })
  app.patch<{ Params: { board: string; user: string } }>(
    '/api/boards/:board/members/:user',
    async (req, reply) => {
      const { writer, actor } = await auth(req.params.board, req.headers.authorization)
      const input = changeRole.safeParse(req.body)
      const user = resourceId.safeParse(req.params.user)
      if (!input.success || !user.success) throw new Rejected(400, 'INVALID_ROLE')
      await writer.changeRole(actor, user.data, input.data.role)
      return reply.code(204).send()
    },
  )
  sockets(app, authorize, origin)
}
