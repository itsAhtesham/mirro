import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { test } from 'node:test'
import { consume, enqueue } from '../apps/worker/test/queue.js'
import { exerciseDatabase, verifyRecovery } from '../packages/database/test/storage.js'

test('Phase 2 storage on a disposable Compose project', async () => {
  const project = `mirro-test-${randomUUID()}`
  const password = randomUUID() + '$MIRRO_UNSET_EXAMPLE'
  const sample = readFileSync('.env.example', 'utf8')
  const contents = sample.replace("POSTGRES_PASSWORD=''", () => `POSTGRES_PASSWORD='${password}'`)
  const nodePassword = parseEnv(contents).POSTGRES_PASSWORD
  assert.equal(nodePassword, password)
  const directory = mkdtempSync(join(tmpdir(), 'mirro-storage-'))
  const envFile = join(directory, '.env')
  writeFileSync(envFile, contents, { mode: 0o600 })
  const composeEnv: NodeJS.ProcessEnv = {
    ...process.env,
    POSTGRES_HOST_PORT: '0',
    REDIS_HOST_PORT: '0',
  }
  delete composeEnv.POSTGRES_PASSWORD
  delete composeEnv.MIRRO_UNSET_EXAMPLE
  function compose(...args: string[]) {
    return execFileSync(
      'docker',
      ['compose', '--env-file', envFile, '-p', project, '-f', 'infra/compose.yaml', ...args],
      {
        env: composeEnv,
        encoding: 'utf8',
        timeout: 120000,
      },
    ).trim()
  }
  function port(service: string, internal: number) {
    const match = /^127\.0\.0\.1:(\d+)$/.exec(compose('port', service, String(internal)))
    assert.ok(match, 'Expected a temporary loopback port')
    return Number(match[1])
  }
  const url = () => `postgresql://mirro:${password}@127.0.0.1:${port('postgres', 5432)}/mirro`
  try {
    compose('up', '-d', '--wait')
    const databaseUrl = url()
    const localPort = new URL(databaseUrl).port
    for (const command of ['db:migrate', 'db:migrate', 'db:seed', 'db:seed']) {
      execFileSync('pnpm', [command], {
        stdio: 'inherit',
        env: {
          ...process.env,
          DATABASE_URL: command === 'db:migrate' ? databaseUrl : '',
          POSTGRES_HOST_PORT: localPort,
          POSTGRES_PASSWORD: nodePassword,
          NODE_ENV: 'test',
        },
      })
    }
    const original = await exerciseDatabase(databaseUrl)
    const jobId = await enqueue(port('redis', 6379))

    // Recreate containers against the original volumes and rediscover their published ports.
    compose('up', '-d', '--force-recreate', '--wait')
    await verifyRecovery(url(), original)
    await consume(port('redis', 6379), jobId)
  } finally {
    try {
      compose('down', '--volumes')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }
})
