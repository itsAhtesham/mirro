import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'

async function freePort() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  server.close()
  if (!address || typeof address === 'string') throw new Error('No free port')
  return address.port
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = once(child, 'exit')
  child.kill()
  await exited
}

export async function withServers(
  database: string,
  run: (
    address: string,
    restart: () => Promise<void>,
    stopSync: () => Promise<void>,
  ) => Promise<void>,
  mode: 'demo' | 'accounts' | 'evaluation' | 'performance' = 'demo',
  proxy = false,
  publicOrigin?: string,
) {
  const syncPort = await freePort()
  const apiPort = await freePort()
  const webPort = await freePort()
  const env = {
    ...process.env,
    EVAL_ENABLED: String(mode === 'evaluation'),
    TRUSTED_PROXIES: proxy ? '127.0.0.1' : '',
    API_PORT: String(apiPort),
    SYNC_PORT: String(syncPort),
    DATABASE_URL: database,
    MIRRO_DEMO: String(mode === 'demo'),
    MIRRO_AUTH: String(mode !== 'demo'),
    PUBLIC_ORIGIN: publicOrigin ?? 'http://127.0.0.1:' + webPort,
    NODE_ENV: 'test',
  }
  const children: ChildProcess[] = []
  async function start(path: string, args: string[], port: number, health = '/health') {
    const child = spawn(process.execPath, args, {
      cwd: path,
      env,
      stdio: ['ignore', 'ignore', 'inherit'],
    })
    children.push(child)
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) break
      const response = await fetch(`http://127.0.0.1:${port}${health}`).catch(() => null)
      if (response?.ok) return child
      await delay(100)
    }
    throw new Error(`Failed to start ${path}`)
  }
  try {
    const sync = () => start('apps/sync', ['dist/main.js'], syncPort)
    let writer = await sync()
    await start('apps/api', ['dist/main.js'], apiPort)
    await start(
      'apps/web',
      [
        'node_modules/vite/bin/vite.js',
        ...(mode === 'performance' ? ['preview'] : []),
        '--host',
        '127.0.0.1',
        '--port',
        String(webPort),
        '--strictPort',
      ],
      webPort,
      '/',
    )
    await run(
      `http://127.0.0.1:${webPort}`,
      async () => {
        await stop(writer)
        writer = await sync()
      },
      () => stop(writer),
    )
  } finally {
    await Promise.all(children.map(stop))
  }
}
