import { loadPort } from '@mirro/config'
import { createApp } from './app.js'

const app = createApp()
const address = await app.listen({ host: '127.0.0.1', port: loadPort('sync') })
console.log('Mirro sync listening on', address)
