import { expect, it } from 'vitest'
import { normalizeEmail } from '../src/index.js'

it('uses one storage key for equivalent addresses', () => {
  expect(normalizeEmail('\u00a0\tUSER@Example.com \r\n')).toBe('user@example.com')
})

it.each(['', '   ', '\t', '\r\n', '\u2003', 'a b@example.com', 'a\tb@example.com'])(
  'rejects invalid whitespace in %j',
  (input) => {
    expect(() => normalizeEmail(input)).toThrow('Email')
  },
)
