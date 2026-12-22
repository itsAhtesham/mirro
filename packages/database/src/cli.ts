import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { connectDatabase, type Database } from './client.js'

export function databaseUrl(env: NodeJS.ProcessEnv): string {
  if (env.DATABASE_URL) {
    if (!URL.canParse(env.DATABASE_URL)) throw new Error('Invalid DATABASE_URL')
    const url = new URL(env.DATABASE_URL)
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      url.pathname.length < 2
    ) {
      throw new Error('DATABASE_URL must specify a PostgreSQL host and database')
    }
    return env.DATABASE_URL
  }
  if (!env.POSTGRES_PASSWORD) throw new Error('Set DATABASE_URL or the local POSTGRES_PASSWORD')
  const url = new URL('postgresql://mirro@127.0.0.1:55432/mirro')
  if (env.POSTGRES_HOST_PORT) {
    const port = Number(env.POSTGRES_HOST_PORT)
    if (!/^\d+$/.test(env.POSTGRES_HOST_PORT) || port < 1 || port > 65535) {
      throw new Error('Invalid POSTGRES_HOST_PORT')
    }
    url.port = String(port)
  }
  url.password = encodeURIComponent(env.POSTGRES_PASSWORD)
  return url.href
}

export function seedDatabaseUrl(env: NodeJS.ProcessEnv, args: readonly string[]): string {
  const mode = env.NODE_ENV?.trim().toLowerCase()
  if (mode === 'production') throw new Error('Development fixtures are disabled in production')

  const connectionString = databaseUrl(env)
  const target = new URL(connectionString)
  // node-postgres accepts connection overrides in the query string.
  for (const key of target.searchParams.keys()) {
    if (['host', 'hostaddr', 'connectionstring'].includes(key.toLowerCase())) {
      throw new Error('Seeding rejects host overrides in the URL query string')
    }
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname.toLowerCase())
  if (!local && !(mode === 'development' && args.includes('--allow-remote'))) {
    throw new Error('Remote seeding requires NODE_ENV=development and --allow-remote')
  }
  return connectionString
}

export function localDemoUrl(env: NodeJS.ProcessEnv) {
  return seedDatabaseUrl(env, [])
}

export async function runCommand(
  command: 'migrate' | 'seed',
  action: (db: Database) => Promise<void>,
) {
  const file = new URL('../../../.env', import.meta.url)
  if (existsSync(file)) loadEnvFile(file)
  const url =
    command === 'seed'
      ? seedDatabaseUrl(process.env, process.argv.slice(2))
      : databaseUrl(process.env)
  const connection = connectDatabase(url)
  try {
    await action(connection.db)
  } finally {
    await connection.close()
  }
}
