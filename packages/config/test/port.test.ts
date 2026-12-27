import { expect, it } from 'vitest'
import { servicePort, evaluationEnabled, trustedProxies } from '../src/index.js'

it('keeps each process on a distinct default port', () => {
  expect(servicePort('api', {})).toBe(4100)
  expect(servicePort('sync', {})).toBe(4101)
  expect(servicePort('worker', {})).toBe(4102)
})

it('reads only the requested service port', () => {
  expect(servicePort('sync', { API_PORT: 'invalid', SYNC_PORT: '5555' })).toBe(5555)
})

it.each(['', '0', '65536', '40.5', '123abc', '-42', '1e3'])('rejects invalid port %s', (value) => {
  expect(() => servicePort('worker', { WORKER_PORT: value })).toThrow('WORKER_PORT')
})

it('enables evaluation only by explicit opt-in with accounts', () => {
  expect(evaluationEnabled({ NODE_ENV: 'production' })).toBe(false)
  expect(evaluationEnabled({ EVAL_ENABLED: 'true' })).toBe(false)
  expect(evaluationEnabled({ MIRRO_AUTH: 'true', EVAL_ENABLED: 'true' })).toBe(true)
  expect(evaluationEnabled({ MIRRO_AUTH: 'true', EVAL_ENABLED: '1' })).toBe(false)
})

it('refuses wildcard, host and network proxy trust settings', () => {
  expect(trustedProxies({})).toBe(false)
  expect(trustedProxies({ TRUSTED_PROXIES: '127.0.0.1, ::1' })).toEqual(['127.0.0.1', '::1'])
  for (const input of ['*', 'true', '127.0.0.0/8', 'localhost'])
    expect(() => trustedProxies({ TRUSTED_PROXIES: input })).toThrow()
})
