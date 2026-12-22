import { describe, expect, it } from 'vitest'
import { createApp as api } from '../apps/api/src/app.js'
import { createApp as sync } from '../apps/sync/src/app.js'
import { createApp as worker } from '../apps/worker/src/app.js'

describe.each([
  { service: 'api', createApp: api },
  { service: 'sync', createApp: sync },
  { service: 'worker', createApp: worker },
])('$service process', ({ service, createApp }) => {
  it('identifies itself on the health route', async () => {
    const app = createApp()
    try {
      const response = await app.inject({ method: 'GET', url: '/health' })
      expect(response.statusCode).toBe(200)
      expect(response.json<unknown>()).toEqual({ service, status: 'ok' })
    } finally {
      await app.close()
    }
  })
})
