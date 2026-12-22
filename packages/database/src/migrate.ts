import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { runCommand } from './cli.js'

const migrationsFolder = fileURLToPath(new URL('../migrations/', import.meta.url))
await runCommand('migrate', (db) => migrate(db, { migrationsFolder }))
console.log('Database migrations applied')
