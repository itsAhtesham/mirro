import rateLimit from '@fastify/rate-limit'
import type { FastifyInstance } from 'fastify'
import { bearerToken, loginInput, registrationInput } from '@mirro/shared'
import {
  digestToken,
  findAccount,
  registerAccount,
  resolveSession,
  restoreSession,
  revokeSession,
  startSession,
  type Database,
} from '@mirro/database'
import { hashPassword, verifyPassword } from './password.js'
import { browserToken, sessionCookie } from './cookie.js'

export async function installAuth(app: FastifyInstance, db: Database, origin: string) {
  await app.register(rateLimit, { global: false })
  const credentials = {
    bodyLimit: 4096,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    if (request.headers.origin && request.headers.origin !== origin)
      return reply.code(403).send({ error: 'INVALID_ORIGIN' })
  })
  // Database errors can contain query parameters. Keep them out of responses and logs.
  app.setErrorHandler((error, _request, reply) => {
    if (
      error instanceof Error &&
      'statusCode' in error &&
      typeof error.statusCode === 'number' &&
      error.statusCode >= 400 &&
      error.statusCode < 500
    ) {
      return reply
        .code(error.statusCode)
        .send({ error: error.statusCode === 429 ? 'RATE_LIMITED' : 'INVALID_INPUT' })
    }
    return reply.code(503).send({ error: 'AUTH_UNAVAILABLE' })
  })

  app.post('/register', credentials, async (request, reply) => {
    const parsed = registrationInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_INPUT' })
    const { email, displayName, password } = parsed.data
    const session = await registerAccount(db, {
      email,
      displayName,
      passwordHash: await hashPassword(password),
    })
    if (!session) return reply.code(409).send({ error: 'EMAIL_UNAVAILABLE' })
    if (request.headers.origin === origin)
      reply.header('Set-Cookie', sessionCookie(origin, session.token, session.expiresAt))
    return reply.code(201).send(session)
  })

  app.post('/login', credentials, async (request, reply) => {
    const parsed = loginInput.safeParse(request.body)
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_INPUT' })
    const account = await findAccount(db, parsed.data.email)
    const valid = await verifyPassword(account?.passwordHash, parsed.data.password)
    if (!account || !valid) return reply.code(401).send({ error: 'INVALID_CREDENTIALS' })
    const { id, email, displayName } = account
    const session = await startSession(db, { id, email, displayName })
    if (request.headers.origin === origin)
      reply.header('Set-Cookie', sessionCookie(origin, session.token, session.expiresAt))
    return session
  })

  app.post('/restore', async (request, reply) => {
    if (request.headers.origin !== origin) return reply.code(403).send({ error: 'INVALID_ORIGIN' })
    const token = browserToken(request.headers.cookie)
    const session = token && (await restoreSession(db, token))
    if (!session) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    return session
  })

  app.get('/me', async (request, reply) => {
    const token = bearerToken(request.headers.authorization)
    const session = token && (await resolveSession(db, digestToken(token)))
    if (!session) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    return session
  })

  app.post('/logout', async (request, reply) => {
    const token = bearerToken(request.headers.authorization)
    const revoked = token && (await revokeSession(db, digestToken(token)))
    if (token && token === browserToken(request.headers.cookie))
      reply.header('Set-Cookie', sessionCookie(origin, '', new Date(0).toISOString()))
    if (!revoked) return reply.code(401).send({ error: 'UNAUTHORIZED' })
    return reply.code(204).send()
  })
}
