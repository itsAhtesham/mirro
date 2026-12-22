import Fastify from 'fastify'
import type { Health } from '@mirro/shared'

export function createApp() {
  const app = Fastify()
  app.get('/health', (): Health => ({ service: 'api', status: 'ok' }))
  return app
}
