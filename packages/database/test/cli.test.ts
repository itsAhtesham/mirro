import { expect, it } from 'vitest'
import { databaseUrl, seedDatabaseUrl } from '../src/cli.js'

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

const remote = 'postgresql://user:secret@dev.example.invalid/db'

it.each(['localhost', '127.0.0.1', '[::1]'])('allows local seeding on %s', (host) => {
  const url = `postgres://${host}:5432/mirro?sslmode=disable`
  expect(seedDatabaseUrl({ DATABASE_URL: url }, [])).toBe(url)
})

it.each([
  remote,
  'postgresql://localhost.example.invalid/db',
  'postgresql://localhost@dev.example.invalid/db',
])('blocks accidental remote seeding', (url) => {
  expect(() => seedDatabaseUrl({ DATABASE_URL: url }, [])).toThrow('--allow-remote')
  expect(() => seedDatabaseUrl({ DATABASE_URL: url, NODE_ENV: 'development' }, [])).toThrow(
    '--allow-remote',
  )
  expect(() => seedDatabaseUrl({ DATABASE_URL: url }, ['--allow-remote'])).toThrow('NODE_ENV')
})

it('allows an explicit remote development seed without changing migration behavior', () => {
  expect(
    seedDatabaseUrl({ DATABASE_URL: remote, NODE_ENV: 'development' }, ['--allow-remote']),
  ).toBe(remote)
  expect(databaseUrl({ DATABASE_URL: remote, NODE_ENV: 'production' })).toBe(remote)
})

it.each(['host', '%68ost', 'hostaddr', 'connectionString'])(
  'rejects a %s query override',
  (key) => {
    expect(() =>
      seedDatabaseUrl({ DATABASE_URL: `postgres://localhost/db?${key}=other` }, []),
    ).toThrow('query string')
  },
)

it.each([remote, 'postgres://localhost/db'])('never seeds in production', (url) => {
  expect(() =>
    seedDatabaseUrl({ DATABASE_URL: url, NODE_ENV: 'production' }, ['--allow-remote']),
  ).toThrow('production')
})
