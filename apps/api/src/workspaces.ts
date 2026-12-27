import type { FastifyInstance, FastifyRequest } from 'fastify'
import {
  commentInput,
  evalToken,
  acceptInput,
  bearerToken,
  boardInput,
  linkInput,
  resourceId,
  workspaceInput,
} from '@mirro/shared'
import {
  getAIJob,
  listAIJobs,
  readDiscussion,
  replyToThread,
  listMentions,
  markMentionRead,
  acceptLink,
  createBoard,
  createWorkspace,
  getBoard,
  issueLink,
  listAccess,
  listBoards,
  listWorkspaces,
  revokeLink,
  StorageError,
  withSession,
  type Database,
} from '@mirro/database'

class InvalidInput extends Error {}
function parse<T>(
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  value: unknown,
) {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new InvalidInput()
  return parsed.data
}

export function installWorkspaces(app: FastifyInstance, db: Database, evaluation = false) {
  app.addHook('onRequest', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store')
  })
  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof StorageError) {
      const status = {
        UNAUTHORIZED: 401,
        BOARD_EDIT_DENIED: 403,
        LINK_UNAVAILABLE: 404,
        ALREADY_MEMBER: 409,
        LAST_OWNER: 409,
        VERSION_UNAVAILABLE: 404,
        AI_UNAVAILABLE: 404,
        AI_CONFLICT: 409,
        AI_LIMIT: 429,
        AI_CANCELLED: 409,
        DISCUSSION_UNAVAILABLE: 404,
        MENTION_UNAVAILABLE: 409,
        STALE_BOARD_REVISION: 409,
        DUPLICATE_OPERATION: 409,
      }
      return reply.code(status[error.code]).send({ error: error.code })
    }
    if (
      error instanceof InvalidInput ||
      (error instanceof Error && 'statusCode' in error && error.statusCode === 400)
    )
      return reply.code(400).send({ error: 'INVALID_INPUT' })
    return reply.code(503).send({ error: 'UNAVAILABLE' })
  })

  function run<T>(req: FastifyRequest, work: (tx: Database, userId: string) => Promise<T>) {
    const token = bearerToken(req.headers.authorization)
    if (!token) throw new StorageError('UNAUTHORIZED')
    return withSession(db, token, work)
  }

  type Resource = { Params: { id: string } }
  const id = (req: FastifyRequest<Resource>) => parse(resourceId, req.params.id)
  function discuss<T>(req: FastifyRequest, work: (tx: Database, user: string) => Promise<T>) {
    const header = req.headers.authorization
    const token =
      bearerToken(header) ??
      (evaluation && evalToken.safeParse(/^Bearer (\S+)$/i.exec(header ?? '')?.[1]).data)
    if (!token) throw new StorageError('UNAUTHORIZED')
    return withSession(db, token, work)
  }
  app.get<Resource>('/boards/:id/ai/jobs', (req) =>
    discuss(req, (tx, user) => listAIJobs(tx, id(req), user)),
  )
  app.get<Resource>('/ai/jobs/:id', (req) =>
    discuss(req, (tx, user) => getAIJob(tx, user, id(req))),
  )
  app.get<Resource>('/boards/:id/threads', (req) =>
    discuss(req, (tx, user) => readDiscussion(tx, user, id(req))),
  )
  app.post<Resource>('/threads/:id/comments', async (req, reply) => {
    const result = await discuss(req, (tx, user) =>
      replyToThread(tx, user, id(req), parse(commentInput, req.body)),
    )
    return reply.code(201).send(result)
  })
  app.get('/notifications', (req) => discuss(req, listMentions))
  app.patch<Resource>('/notifications/:id', async (req, reply) => {
    await discuss(req, (tx, user) => markMentionRead(tx, user, id(req)))
    return reply.code(204).send()
  })
  app.get('/workspaces', async (req) => run(req, listWorkspaces))
  app.post('/workspaces', async (req, reply) => {
    const workspace = await run(req, (tx, user) =>
      createWorkspace(tx, user, parse(workspaceInput, req.body).name),
    )
    return reply.code(201).send(workspace)
  })
  app.get<Resource>('/workspaces/:id/boards', async (req) =>
    run(req, (tx, user) => listBoards(tx, user, id(req))),
  )
  app.post<Resource>('/workspaces/:id/boards', async (req, reply) => {
    const board = await run(req, (tx, user) =>
      createBoard(tx, user, id(req), parse(boardInput, req.body).title),
    )
    return reply.code(201).send(board)
  })
  app.get<Resource>('/boards/:id', async (req) =>
    run(req, (tx, user) => getBoard(tx, user, id(req))),
  )
  app.get<Resource>('/boards/:id/access', async (req) =>
    run(req, (tx, user) => listAccess(tx, user, id(req))),
  )
  app.post<Resource>('/boards/:id/links', async (req, reply) => {
    const issued = await run(req, (tx, user) =>
      issueLink(tx, user, id(req), parse(linkInput, req.body).role),
    )
    return reply.code(201).send(issued)
  })
  app.delete<{ Params: { id: string; link: string } }>(
    '/boards/:id/links/:link',
    async (req, reply) => {
      await run(req, (tx, user) =>
        revokeLink(tx, user, id(req), parse(resourceId, req.params.link)),
      )
      return reply.code(204).send()
    },
  )
  app.post('/invitations/accept', async (req) =>
    run(req, (tx, user) => acceptLink(tx, user, parse(acceptInput, req.body).token)),
  )
}
