import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Queue, Worker } from 'bullmq'

const name = 'mirro-storage-test'

export async function enqueue(port: number) {
  const queue = new Queue(name, { connection: { host: '127.0.0.1', port } })
  try {
    const job = await queue.add('ping', { message: 'ping' }, { jobId: randomUUID() })
    assert.ok(job.id)
    return job.id
  } finally {
    await queue.close()
  }
}

export async function consume(port: number, jobId: string) {
  const connection = { host: '127.0.0.1', port }
  const queue = new Queue(name, { connection })
  const worker = new Worker<unknown, string>(
    name,
    async (job) => {
      assert.equal(job.id, jobId)
      assert.deepEqual(job.data, { message: 'ping' })
      return 'pong'
    },
    { connection, autorun: false },
  )
  try {
    const job = await queue.getJob(jobId)
    assert.equal(await job?.getState(), 'waiting')
    // Subscribe before starting the worker. A fast job can finish before a separate
    // QueueEvents connection has begun reading Redis events.
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Worker timed out')), 10000)
      timeout.unref()
      worker.once('completed', () => {
        clearTimeout(timeout)
        resolve()
      })
      worker.once('failed', (_, error) => reject(error))
      worker.once('error', reject)
      worker.run().catch(reject)
    })
    const completed = await queue.getJob(jobId)
    assert.equal(await completed?.getState(), 'completed')
    assert.equal(completed?.returnvalue, 'pong')
  } finally {
    await Promise.all([worker.close(), queue.close()])
  }
}
