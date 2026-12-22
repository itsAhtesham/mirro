import { deepStrictEqual } from 'node:assert'
import { loadPort } from '@mirro/config'

async function request(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`)
  return response
}

const web = await request('http://localhost:5173/')
if (!(await web.text()).includes('id="root"')) throw new Error('Missing React mount point')
console.log('Web entry page loaded')

for (const service of ['api', 'sync', 'worker'] as const) {
  const response = await request(`http://127.0.0.1:${loadPort(service)}/health`)
  const body: unknown = await response.json()
  deepStrictEqual(body, { service, status: 'ok' })
  console.log(`${service} is healthy`)
}
