import { aiRequest, threadInput, changeRole, resourceId } from '@mirro/shared'
import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { versionInput, noteInput, notePatch, objectId, operationId } from '@mirro/crdt'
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
  function generation(value: unknown) {
    if (value === undefined) return
    if (typeof value !== 'string' || !/^\d{1,10}$/.test(value))
      throw new Rejected(400, 'INVALID_GENERATION')
    return Number(value)
  }
  app.post<BoardRoute>('/api/boards/:board/threads', async (req, reply) => {
    const { writer, actor } = await auth(req.params.board, req.headers.authorization)
    const input = threadInput.safeParse(req.body)
    if (!input.success) throw new Rejected(400, 'INVALID_COMMENT')
    return reply
      .header('Cache-Control', 'no-store')
      .code(201)
      .send(await writer.startThread(actor, input.data))
  })
  const jobs = '/api/boards/:board/ai/jobs'
  app.post<BoardRoute>(jobs, async (req, reply) => {
    const { writer, actor } = await auth(req.params.board, req.headers.authorization)
    const data = aiRequest.safeParse(req.body)
    if (!data.success) throw new Rejected(400, 'INVALID_AI_REQUEST')
    return reply.code(202).send(await writer.enqueue(actor, data.data))
  })
  type ActionRoute = { Params: { board: string; id: string } }
  for (const command of ['retry', 'cancel'] as const) {
    app.post<ActionRoute>(jobs + '/:id/' + command, async (req) => {
      const { writer, actor } = await auth(req.params.board, req.headers.authorization)
      return writer.control(actor, operation(req.params.id), command)
    })
  }
  app.post<ActionRoute>('/api/boards/:board/ai/actions/:id/undo', async (req) => {
    const { writer, actor } = await auth(req.params.board, req.headers.authorization)
    return writer.undoAI(actor, operation(req.params.id))
  })
  const versions = '/api/boards/:board/versions'
  type VersionRoute = { Params: { board: string; id: string } }
  async function member(board: string, header: string | undefined) {
    const result = await auth(board, header)
    if (result.actor.evaluation) throw new Rejected(403, 'BOARD_EDIT_DENIED')
    return result
  }
  app.get<BoardRoute>(versions, async (req) => {
    const { writer, actor } = await member(req.params.board, req.headers.authorization)
    return { versions: await writer.versions(actor) }
  })
  app.post<BoardRoute>(versions, async (req, reply) => {
    const { writer, actor } = await member(req.params.board, req.headers.authorization)
    const input = versionInput.safeParse(req.body)
    if (!input.success) throw new Rejected(400, 'INVALID_LABEL')
    return reply.code(201).send(await writer.save(actor, input.data.label))
  })
  app.get<VersionRoute>(versions + '/:id', async (req) => {
    const { writer, actor } = await member(req.params.board, req.headers.authorization)
    return { objects: await writer.preview(actor, operation(req.params.id)) }
  })
  app.post<VersionRoute>(versions + '/:id/restore', async (req) => {
    const { writer, actor } = await member(req.params.board, req.headers.authorization)
    return writer.restore(actor, operation(req.params.id))
  })
  app.get<BoardRoute>(objects, async (req) => {
    const { writer, actor } = await auth(req.params.board, req.headers.authorization)
    return { objects: await writer.read(actor) }
  })
  app.post<BoardRoute>(objects, async (req) => {
    const { writer, actor } = await auth(req.params.board, req.headers.authorization)
    const id = operation(req.headers['idempotency-key'])
    const note = noteInput.safeParse(req.body)
    if (!note.success) throw new Rejected(400, 'INVALID_NOTE')
    await writer.write(
      actor,
      id,
      { kind: 'create', note: { id, ...note.data } },
      generation(req.headers['x-board-generation']),
    )
    return { id }
  })
  app.patch<{ Params: { board: string; id: string } }>(objects + '/:id', async (req) => {
    const { writer, actor } = await auth(req.params.board, req.headers.authorization)
    const id = operation(req.headers['idempotency-key'])
    const target = objectId.safeParse(req.params.id)
    if (!target.success) throw new Rejected(400, 'INVALID_ID')
    const changes = notePatch.safeParse(req.body)
    if (!changes.success) throw new Rejected(400, 'INVALID_PATCH')
    await writer.write(
      actor,
      id,
      { kind: 'patch', id: target.data, changes: changes.data },
      generation(req.headers['x-board-generation']),
    )
    return { id: target.data }
  })
  app.patch<{ Params: { board: string; user: string } }>(
    '/api/boards/:board/members/:user',
    async (req, reply) => {
      const { writer, actor } = await auth(req.params.board, req.headers.authorization)
      if (actor.evaluation) throw new Rejected(403, 'BOARD_EDIT_DENIED')
      const input = changeRole.safeParse(req.body)
      const user = resourceId.safeParse(req.params.user)
      if (!input.success || !user.success) throw new Rejected(400, 'INVALID_ROLE')
      await writer.changeRole(actor, user.data, input.data.role)
      return reply.code(204).send()
    },
  )
  sockets(app, authorize, origin)
}
