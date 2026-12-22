import type { FastifyInstance } from 'fastify'

// The sync service owns the only mutable document. REST never writes a parallel copy.
export function registerBoards(app: FastifyInstance, port: number) {
  app.route({
    method: ['GET', 'POST', 'PATCH'],
    url: '/api/*',
    async handler(request, reply) {
      const headers = new Headers()
      for (const name of ['authorization', 'idempotency-key']) {
        const value = request.headers[name]
        if (typeof value === 'string') headers.set(name, value)
      }
      const options: RequestInit = {
        method: request.method,
        headers,
        signal: AbortSignal.timeout(5000),
      }
      if (request.body !== undefined) {
        headers.set('content-type', 'application/json')
        options.body = JSON.stringify(request.body)
      }
      try {
        const result = await fetch(`http://127.0.0.1:${port}${request.url}`, options)
        return reply
          .code(result.status)
          .type('application/json')
          .send(await result.text())
      } catch {
        return reply.code(503).send({ error: 'SYNC_UNAVAILABLE' })
      }
    },
  })
}
