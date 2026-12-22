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

export async function runCommand(action: (db: Database) => Promise<void>) {
  const file = new URL('../../../.env', import.meta.url)
  if (existsSync(file)) loadEnvFile(file)
  const connection = connectDatabase(databaseUrl(process.env))
  try {
    await action(connection.db)
  } finally {
    await connection.close()
  }
}
