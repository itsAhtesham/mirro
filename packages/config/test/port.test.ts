import { expect, it } from 'vitest'
import { servicePort } from '../src/index.js'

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
