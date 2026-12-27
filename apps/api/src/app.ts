import Fastify from 'fastify'
import type { Health } from '@mirro/shared'

export function createApp(trustProxy: string[] | false = false) {
  const app = Fastify({ trustProxy })
  app.get('/health', (): Health => ({ service: 'api', status: 'ok' }))
  return app
}
