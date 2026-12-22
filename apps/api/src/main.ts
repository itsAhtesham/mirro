import { registerBoards } from './boards.js'
import { loadPort } from '@mirro/config'
import { createApp } from './app.js'

const app = createApp()
const port = loadPort('api')
if (process.env.MIRRO_DEMO === 'true' && process.env.NODE_ENV !== 'production')
  registerBoards(app, loadPort('sync'))
const address = await app.listen({ host: '127.0.0.1', port })
console.log('Mirro api listening on', address)
