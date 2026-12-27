import { joinPresence } from './presence.js'
import type { FastifyInstance } from 'fastify'
import { clientMessage, maxFrameBytes, type ServerMessage } from '@mirro/crdt'
import { WebSocketServer, WebSocket } from 'ws'
import type { Authorize } from './access.js'
import type { Listener } from './writer.js'
import { Rejected, failure } from './failure.js'

export function sockets(app: FastifyInstance, authorize: Authorize, origin: string) {
  const server = new WebSocketServer({ noServer: true, maxPayload: maxFrameBytes })
  app.server.on('upgrade', (request, socket, head) => {
    const board = /^\/sync\/([a-f0-9-]{36})$/i.exec(request.url ?? '')?.[1]
    if (!board || request.headers.origin !== origin) return socket.destroy()
    server.handleUpgrade(request, socket, head, (ws) => connect(ws, board))
  })
  function connect(ws: WebSocket, board: string) {
    let presence: ReturnType<typeof joinPresence> | undefined
    const send = (message: ServerMessage) => {
      if (ws.readyState !== WebSocket.OPEN) return
      if (message.kind === 'peer' && message.peer.point && ws.bufferedAmount > 65536) return
      ws.send(JSON.stringify(message))
    }
    const fail = (code: string) => {
      presence?.leave()
      send({ kind: 'error', code })
      if (code === 'SYNC_UNAVAILABLE') ws.close(1011, 'Sync unavailable')
      else ws.close(1008, 'Request rejected')
    }
    const publish: Listener = (data) => {
      if (typeof data === 'string') fail(data)
      else send({ kind: 'update', data: data.toString('base64') })
    }
    const timer = setTimeout(() => ws.close(1013, 'Join timed out'), 5000)
    // Revalidate idle subscriptions too. No cursor coordinates go to storage.
    let missed = 0
    ws.on('pong', () => {
      missed = 0
    })
    let checking = false
    const heartbeat = setInterval(async () => {
      if (ws.readyState !== WebSocket.OPEN) return
      if (++missed > 2) return ws.terminate()
      ws.ping()
      if (!connection || !presence || checking) return
      checking = true
      try {
        await connection.writer.checkAccess(connection.actor)
      } catch (error) {
        fail(failure(error).code)
      } finally {
        checking = false
      }
    }, 3000)
    let joined = false
    let expiry: NodeJS.Timeout | undefined
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      clearInterval(heartbeat)
      clearTimeout(timer)
      clearTimeout(expiry)
      presence?.leave()
      connection?.writer.leave(publish)
    })
    let connection: Awaited<ReturnType<Authorize>> | undefined
    let pending = Promise.resolve()
    ws.on('message', (raw, binary) => {
      pending = pending
        .then(async () => {
          if (ws.readyState !== WebSocket.OPEN) return
          if (binary) throw new Rejected(400, 'INVALID_MESSAGE')
          const parsed = clientMessage.safeParse(JSON.parse(raw.toString()))
          if (!parsed.success) throw new Rejected(400, 'INVALID_MESSAGE')
          const message = parsed.data
          if (message.kind === 'join' && !connection) {
            connection = await authorize(board, message.token)
            const { writer, actor } = connection
            await writer.join(actor, publish, (data, generation, role) => {
              if (ws.readyState !== WebSocket.OPEN) throw new Rejected(400, 'CLOSED')
              joined = true
              clearTimeout(timer)
              clearTimeout(expiry)
              if (actor.expiresAt)
                expiry = setTimeout(
                  () => fail('UNAUTHORIZED'),
                  Math.max(0, actor.expiresAt.getTime() - Date.now()),
                )
              send({ kind: 'state', data: data.toString('base64'), generation, role })
              if (message.presence && !presence)
                presence = joinPresence(writer, actor.displayName ?? role, send)
            })
          } else if (message.kind === 'cursor' && connection && presence) {
            presence.move(message.point)
          } else if (message.kind === 'edit' && connection) {
            await connection.writer.write(connection.actor, message.id, {
              kind: 'socket',
              generation: message.generation,
              data: Buffer.from(message.data, 'base64'),
            })
            send({ kind: 'ack', id: message.id })
          } else throw new Rejected(401, 'JOIN_REQUIRED')
        })
        .catch((error: unknown) => {
          const code = error instanceof SyntaxError ? 'INVALID_MESSAGE' : failure(error).code
          // An in-flight edit may arrive after the viewer state. Keep its read subscription.
          if (code === 'BOARD_EDIT_DENIED' && joined && connection?.actor.sessionDigest) {
            send({ kind: 'error', code })
            return
          }
          fail(code)
        })
    })
  }
  app.addHook('preClose', async () => {
    for (const client of server.clients) client.terminate()
    server.close()
  })
}
