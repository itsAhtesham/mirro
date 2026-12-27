import limit from '@fastify/rate-limit'
import { evaluationEnabled, trustedProxies, appMode, loadPort } from '@mirro/config'
import { createEvaluation, connectDatabase, databaseUrl } from '@mirro/database'
import { createApp } from './app.js'
import { installAuth } from './auth/routes.js'
import { registerBoards } from './boards.js'
import { installWorkspaces } from './workspaces.js'

const port = loadPort('api')
const mode = appMode(process.env)
const app = createApp(trustedProxies(process.env))
const evaluation = evaluationEnabled(process.env)
if (mode === 'accounts') {
  const connection = connectDatabase(databaseUrl(process.env))
  app.addHook('onClose', connection.close)
  const origin = new URL(process.env.PUBLIC_ORIGIN || 'http://localhost:5173').origin
  if (evaluation) {
    await app.register(async (scoped) => {
      await scoped.register(limit, { global: false })

      // The evaluator may send an empty POST with a JSON content type.
      // Scope the exception to this bodyless route so normal JSON validation stays strict.
      const parse = scoped.getDefaultJsonParser('error', 'error')
      scoped.removeContentTypeParser('application/json')
      scoped.addContentTypeParser('application/json', { parseAs: 'string' }, (req, raw, done) => {
        if (!raw.toString().trim()) return done(null, undefined)
        parse(req, raw.toString(), done)
      })
      scoped.post(
        '/api/eval/session',
        { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, bodyLimit: 1024 },
        async (req, reply) => {
          reply.header('Cache-Control', 'no-store')
          if (req.headers.origin && req.headers.origin !== origin)
            return reply.code(403).send({ error: 'INVALID_ORIGIN' })
          try {
            return await createEvaluation(connection.db)
          } catch {
            return reply.code(503).send({ error: 'SESSION_UNAVAILABLE' })
          }
        },
      )
    })
  }
  await app.register(async (routes) => installWorkspaces(routes, connection.db, evaluation), {
    prefix: '/api',
  })
  await app.register(async (routes) => installAuth(routes, connection.db, origin), {
    prefix: '/api/auth',
  })
}
if (mode !== 'preview') registerBoards(app, loadPort('sync'), mode === 'demo', evaluation)
const address = await app.listen({ host: '127.0.0.1', port })
console.log('Mirro api listening on', address)
