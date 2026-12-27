// Single-replica entry point for the production Docker image (Node 24).
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'

const domain = process.env.RAILWAY_PUBLIC_DOMAIN
const configured = process.env.PUBLIC_ORIGIN || (domain ? 'https://' + domain : '')
if (!URL.canParse(configured)) throw new Error('Set PUBLIC_ORIGIN or generate a Railway domain')
const origin = new URL(configured)
if (
  origin.protocol !== 'https:' &&
  !(origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname))
)
  throw new Error('PUBLIC_ORIGIN requires HTTPS outside localhost')
if (origin.href !== origin.origin + '/')
  throw new Error('Expected an origin without path or credentials')
if (!process.env.DATABASE_URL) throw new Error('Missing private DATABASE_URL')
if (process.env.MIRRO_DEMO === 'true') throw new Error('Demo mode is disabled')
const evaluation = process.env.EVAL_ENABLED ?? 'false'
if (
  !['true', 'false'].includes(evaluation) ||
  readFileSync('evaluation.flag', 'utf8') !== evaluation
)
  throw new Error('EVAL_ENABLED must match the flag used to build the web bundle')

const services = new Set<ChildProcess>()
let stopping = false
function stop(code: number) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of services) child.kill('SIGTERM')
  // A hung model call or socket must not leave an orphan writer.
  setTimeout(() => {
    for (const child of services) child.kill('SIGKILL')
  }, 8000).unref()
}
process.on('SIGTERM', () => stop(0))
process.on('SIGINT', () => stop(0))
const { AI_API_KEY, ...env } = process.env
function start(command: string, args: string[], settings: NodeJS.ProcessEnv) {
  const child = spawn(command, args, { stdio: 'inherit', env: settings })
  services.add(child)
  child.on('error', () => {
    console.error('Failed to spawn', command)
    stop(1)
  })
  child.on('exit', () => {
    services.delete(child)
    if (!stopping) {
      console.error('Required process exited', args[0])
      stop(1)
    }
  })
}
async function launch() {
  const migration = spawn(process.execPath, ['packages/database/dist/migrate.js'], {
    stdio: 'inherit',
    env,
  })
  services.add(migration)
  const [code] = await once(migration, 'exit')
  services.delete(migration)
  if (code !== 0) throw new Error('Database migration failed')
  if (stopping) return
  const settings = {
    ...env,
    NODE_ENV: 'production',
    PUBLIC_ORIGIN: origin.origin,
    EVAL_ENABLED: evaluation,
    API_PORT: '4100',
    SYNC_PORT: '4101',
    WORKER_PORT: '4102',
    TRUSTED_PROXIES: process.env.RAILWAY_ENVIRONMENT_ID ? '127.0.0.1' : '',
  }
  for (const service of ['api', 'sync', 'worker']) {
    start(
      process.execPath,
      ['apps/' + service + '/dist/main.js'],
      service === 'worker' ? { ...settings, AI_API_KEY: AI_API_KEY ?? '' } : settings,
    )
  }
  // Bind the public port only once all three internal listeners have started.
  for (const port of [4100, 4101, 4102]) {
    const limit = Date.now() + 20000
    while (!stopping) {
      if (Date.now() > limit) throw new Error('Startup deadline exceeded')
      const health = await fetch('http://127.0.0.1:' + port + '/health', {
        signal: AbortSignal.timeout(1500),
      }).catch(() => null)
      if (health?.ok) break
      await delay(150)
    }
  }
  if (!stopping)
    start(
      '/usr/local/bin/caddy',
      ['run', '--config', 'infra/Caddyfile', '--adapter', 'caddyfile'],
      {
        PORT: env.PORT ?? '8080',
        HOME: '/tmp',
      },
    )
}
try {
  await launch()
} catch {
  console.error('Application startup failed')
  stop(1)
}
