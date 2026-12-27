import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:tls'
import { connect, type Socket } from 'node:net'
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import { accountSession } from '../packages/shared/src/index.js'
import { withStorage } from './storage-fixture.js'
import { withServers } from './board-servers.js'
import { status } from './board-hardening.js'

// Terminate TLS on loopback only. Forward the HTTP handshake and upgraded
// stream to the same local web proxy used by the browser suites.
test('local HTTPS, secure cookie restore, WSS, authentication and session revocation', () =>
  withStorage(async ({ url }) => {
    const directory = await mkdtemp(join(tmpdir(), 'board-tls-'))
    const key = join(directory, 'key.pem'),
      cert = join(directory, 'cert.pem')
    const active = new Set<Socket>()
    let target = 0
    try {
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-days',
          '1',
          '-subj',
          '/CN=127.0.0.1',
          '-addext',
          'subjectAltName=IP:127.0.0.1',
          '-keyout',
          key,
          '-out',
          cert,
        ],
        { stdio: 'ignore' },
      )
      const server = createServer(
        { key: await readFile(key), cert: await readFile(cert) },
        (browserSocket) => {
          const upstream = connect(target, '127.0.0.1')
          active.add(browserSocket)
          upstream.on('error', () => browserSocket.destroy())
          browserSocket.on('error', () => upstream.destroy())
          browserSocket.on('close', () => {
            active.delete(browserSocket)
            upstream.destroy()
          })
          upstream.on('close', () => browserSocket.destroy())
          browserSocket.pipe(upstream).pipe(browserSocket)
        },
      )
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      try {
        const socket = server.address()
        assert.ok(socket && typeof socket !== 'string')
        const origin = 'https://127.0.0.1:' + socket.port
        await withServers(
          url(),
          async (local) => {
            target = Number(new URL(local).port)
            const browser = await chromium.launch({
              channel: process.env.CI ? 'chromium' : 'chrome',
            })
            try {
              const page = await browser.newPage({ ignoreHTTPSErrors: true })
              page.setDefaultTimeout(12000)
              // Browser fetch supplies Origin. Inspect cookie flags separately from the response.
              await page.goto(origin)
              const result: unknown = await page.evaluate(async (password) => {
                const reply = await fetch('/api/auth/register', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({
                    email: password + '@example.com',
                    password,
                    displayName: 'Local TLS',
                  }),
                })
                if (reply.status !== 201) throw new Error('Registration failed ' + reply.status)
                return reply.json()
              }, randomUUID())
              const session = accountSession.parse(result)
              assert.ok(session.board)
              const [cookie] = await page.context().cookies(origin + '/api/auth/restore')
              assert.ok(cookie?.httpOnly && cookie.secure && cookie.sameSite === 'Strict')
              const sockets: string[] = []
              page.on('websocket', (ws) => sockets.push(new URL(ws.url()).protocol))
              await page.goto(origin + '/#board=' + session.board)
              await page.reload()
              await status(page, 'Live')
              assert.ok(sockets.includes('wss:'))
              await page.locator('.add-note').click()
              await page.locator('.sticky textarea').fill('TLS check')
              await status(page, 'Live')
              await page.reload()
              await status(page, 'Live')
              await page.locator('.sticky textarea').waitFor()
              assert.equal(await page.locator('.sticky textarea').inputValue(), 'TLS check')
              await page.getByRole('button', { name: 'Sign out' }).click()
              await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
              await page.reload()
              await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
              assert.equal((await page.context().cookies(origin + '/api/auth/restore')).length, 0)
            } finally {
              await browser.close()
            }
          },
          'accounts',
          true,
          origin,
        )
      } finally {
        for (const client of active) client.destroy()
        server.close()
      }
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }))
