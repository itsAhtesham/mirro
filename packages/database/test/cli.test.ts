import { expect, it } from 'vitest'
import { databaseUrl } from '../src/cli.js'

it('uses explicit configuration in preference to local Compose defaults', () => {
  const url = 'postgresql://example.invalid/storage'
  expect(databaseUrl({ DATABASE_URL: url, POSTGRES_PASSWORD: 'unused' })).toBe(url)
})

it('encodes reserved characters in the local password', () => {
  const parsed = new URL(databaseUrl({ POSTGRES_PASSWORD: 'a:b@c/d#e%40' }))
  expect(decodeURIComponent(parsed.password)).toBe('a:b@c/d#e%40')
  expect(parsed.host).toBe('127.0.0.1:55432')
})

it('respects a custom Compose port and rejects an invalid override', () => {
  const env = { POSTGRES_PASSWORD: 'example', POSTGRES_HOST_PORT: '55555' }
  expect(new URL(databaseUrl(env)).port).toBe('55555')
  expect(() => databaseUrl({ ...env, POSTGRES_HOST_PORT: '70000' })).toThrow('POSTGRES_HOST_PORT')
})

it.each(['invalid', 'https://example.invalid/db', 'postgres://example.invalid/'])(
  'rejects %s',
  (value) => {
    expect(() => databaseUrl({ DATABASE_URL: value })).toThrow('DATABASE_URL')
  },
)

it('fails without connection settings', () => {
  expect(() => databaseUrl({})).toThrow('POSTGRES_PASSWORD')
})
