import { connectDatabase, localDemoUrl } from '@mirro/database'
import { installDemo } from './demo.js'
import { loadPort } from '@mirro/config'
import { createApp } from './app.js'

const app = createApp()
const port = loadPort('sync')
if (process.env.MIRRO_DEMO === 'true') {
  const connection = connectDatabase(localDemoUrl(process.env))
  app.addHook('onClose', connection.close)
  await installDemo(app, connection.db)
}
const address = await app.listen({ host: '127.0.0.1', port })
console.log('Mirro sync listening on', address)
