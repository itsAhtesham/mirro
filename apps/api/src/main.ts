import { appMode, loadPort } from '@mirro/config'
import { connectDatabase, databaseUrl } from '@mirro/database'
import { createApp } from './app.js'
import { installAuth } from './auth/routes.js'
import { registerBoards } from './boards.js'

const app = createApp()
const port = loadPort('api')
const mode = appMode(process.env)
if (mode === 'accounts') {
  const connection = connectDatabase(databaseUrl(process.env))
  app.addHook('onClose', connection.close)
  await app.register(async (routes) => installAuth(routes, connection.db), { prefix: '/api/auth' })
}
if (mode !== 'preview') registerBoards(app, loadPort('sync'), mode === 'demo')
const address = await app.listen({ host: '127.0.0.1', port })
console.log('Mirro api listening on', address)
