import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema.js'

export type Database = NodePgDatabase<typeof schema>

export function connectDatabase(connectionString: string) {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 })
  // The pool removes disconnected idle clients. Handle their error event so
  // the queue listeners can reconnect after a database restart.
  pool.on('error', () => console.warn('Idle database connection closed'))
  const db: Database = drizzle(pool, { schema })
  return { db, close: () => pool.end() }
}
