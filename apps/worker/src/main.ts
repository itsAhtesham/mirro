import { groq, ProviderFailure } from './groq.js'
import { redisSettings, startJobs } from './jobs.js'
import { connectDatabase, databaseUrl } from '@mirro/database'
import { appMode, loadPort } from '@mirro/config'
import { createApp } from './app.js'

const app = createApp()
const port = loadPort('worker')
if (appMode(process.env) === 'accounts') {
  const storage = connectDatabase(databaseUrl(process.env))
  app.addHook('onClose', storage.close)
  const provider = process.env.AI_PROVIDER
  if (provider && provider !== 'groq') throw new Error('Expected AI_PROVIDER=groq')
  const call =
    provider === 'groq' && process.env.AI_API_KEY?.trim()
      ? groq(process.env.AI_API_KEY, process.env.AI_MODEL || undefined)
      : async () => {
          throw new ProviderFailure('NO_CREDENTIAL')
        }
  const stop = startJobs(storage.db, redisSettings(process.env), call)
  app.addHook('preClose', stop)
}
const address = await app.listen({ host: '127.0.0.1', port })
console.log('Mirro worker listening on', address)
