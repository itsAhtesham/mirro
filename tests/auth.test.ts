import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '../apps/api/src/auth/password.js'
import { appMode } from '../packages/config/src/index.js'
import { bearerToken, registrationInput } from '../packages/shared/src/index.js'

const input = { email: '  person@example.com ', displayName: '  Riya ', password: 'a'.repeat(15) }

it('trims account fields and preserves password spaces and Unicode', () => {
  const password = ' 🌻'.repeat(8)
  expect(registrationInput.parse({ ...input, password })).toEqual({
    email: 'person@example.com',
    displayName: 'Riya',
    password,
  })
})

it.each([
  { password: '🌻'.repeat(14) },
  { password: ' '.repeat(20) },
  { password: 'a'.repeat(129) },
  { password: input.password + '\ud800' },
  { displayName: '  ' },
  { displayName: 'a\0b' },
  { email: 'a @b.c' },
  { userId: randomUUID() },
])('rejects invalid account input', (change) => {
  expect(registrationInput.safeParse({ ...input, ...change }).success).toBe(false)
})

it('requires an exact opaque bearer credential', () => {
  const token = 'ab'.repeat(32)
  expect(bearerToken('Bearer ' + token)).toBe(token)
  for (const value of [
    undefined,
    token,
    'Bearer ' + token.toUpperCase(),
    'Basic ' + token,
    'Bearer ' + token + ' more',
  ])
    expect(bearerToken(value)).toBeUndefined()
})

it('salts each Argon2id password and rejects passwordless accounts', async () => {
  const password = randomUUID()
  const first = await hashPassword(password)
  expect(first.startsWith('$argon2id$')).toBe(true)
  expect(first !== (await hashPassword(password))).toBe(true)
  expect(await verifyPassword(first, password)).toBe(true)
  expect(await verifyPassword(first, password + ' ')).toBe(false)
  expect(await verifyPassword(null, password)).toBe(false)
})

it('keeps demo identity selection separate from real accounts', () => {
  expect(appMode({})).toBe('preview')
  expect(appMode({ NODE_ENV: 'production' })).toBe('accounts')
  expect(appMode({ MIRRO_AUTH: 'true' })).toBe('accounts')
  expect(() => appMode({ MIRRO_DEMO: 'true', MIRRO_AUTH: 'true' })).toThrow()
  expect(() => appMode({ MIRRO_DEMO: 'true', NODE_ENV: 'production' })).toThrow()
})
