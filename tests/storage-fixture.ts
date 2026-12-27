import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

export async function withStorage(
  run: (storage: {
    url: () => string
    network: string
    restart: () => void
    restoreBackup: () => string
  }) => Promise<void>,
) {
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

    await run({
      url,
      network: project + '_default',
      restoreBackup: () => {
        // Both the archive and the independent target live in this disposable project.
        const copy = new URL(url())
        const source = copy.pathname.slice(1)
        function postgres(command: string, ...args: string[]) {
          compose('exec', '-T', 'postgres', command, '-U', copy.username, ...args)
        }
        const archive = '/tmp/board.dump'
        postgres('pg_dump', '-Fc', '-f', archive, source)
        postgres('createdb', 'recovery')
        postgres('pg_restore', '--exit-on-error', '-d', 'recovery', archive)
        copy.pathname = '/recovery'
        return copy.href
      },
      restart: () => {
        compose('up', '-d', '--force-recreate', '--wait')
      },
    })
  } finally {
    try {
      compose('down', '--volumes')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }
}
