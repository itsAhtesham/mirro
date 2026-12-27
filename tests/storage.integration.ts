import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { connectDatabase, watchAI } from '../packages/database/src/index.js'
import { exerciseDatabase, verifyRecovery } from '../packages/database/test/storage.js'

import { withStorage } from './storage-fixture.js'

test('durable storage, transactional AI notifications and listener reconnect', () =>
  withStorage(async ({ url, restart }) => {
    const original = await exerciseDatabase(url())
    restart()
    await verifyRecovery(url(), original)
    // Idle listeners must not issue periodic queries. A rolled back notification
    // must not wake the consumer and the initial scan must repeat on reconnect.
    let scans = 0
    async function seen(total: number) {
      for (let i = 0; i < 60 && scans < total; i++) await delay(150)
      assert.equal(scans, total)
    }
    const stop = watchAI(url(), 'ai_generate', async () => {
      scans++
      return undefined
    })
    try {
      await seen(1)
      const client = connectDatabase(url())
      try {
        await assert.rejects(
          client.db.transaction(async (tx) => {
            await tx.execute('notify ai_generate')
            throw new Error('rollback')
          }),
          /rollback/,
        )
        await delay(1250)
        assert.equal(scans, 1)
        await client.db.execute('notify ai_generate')
        await seen(2)
        // Terminate only this listener inside the isolated test database.
        await client.db.execute(
          "select pg_terminate_backend(pid) from pg_stat_activity where datname=current_database() and application_name='ai_generate' and pid<>pg_backend_pid()",
        )
      } finally {
        await client.close()
      }
      await seen(3)
    } finally {
      await stop()
    }
  }))
