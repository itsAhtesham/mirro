import { test } from 'node:test'
import { consume, enqueue } from '../apps/worker/test/queue.js'
import { exerciseDatabase, verifyRecovery } from '../packages/database/test/storage.js'

import { withStorage } from './storage-fixture.js'

test('Phase 2 storage on a disposable Compose project', () =>
  withStorage(async ({ url, redis, restart }) => {
    const original = await exerciseDatabase(url())
    const jobId = await enqueue(redis())
    restart()
    await verifyRecovery(url(), original)
    await consume(redis(), jobId)
  }))
