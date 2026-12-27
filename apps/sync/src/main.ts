import { connectDatabase, databaseUrl, localDemoUrl } from '@mirro/database'
import { installDemo } from './demo.js'
import { evaluationEnabled, appMode, loadPort } from '@mirro/config'
import { createApp } from './app.js'
import { startDelivery } from './ai-delivery.js'
import { writerRegistry, accountAccess } from './access.js'
import { installBoards } from './routes.js'

const app = createApp()
const port = loadPort('sync')
const mode = appMode(process.env)
if (mode !== 'preview') {
  const url = mode === 'demo' ? localDemoUrl(process.env) : databaseUrl(process.env)
  const connection = connectDatabase(url)
  app.addHook('onClose', connection.close)
  const writers = writerRegistry(connection.db)
  if (mode === 'accounts') app.addHook('preClose', startDelivery(connection.db, url, writers))
  const authorize =
    mode === 'demo'
      ? await installDemo(app, connection.db)
      : accountAccess(connection.db, evaluationEnabled(process.env), writers)
  const origin = new URL(process.env.PUBLIC_ORIGIN || 'http://localhost:5173').origin
  installBoards(app, authorize, origin)
}
const address = await app.listen({ host: '127.0.0.1', port })
console.log('Mirro sync listening on', address)
