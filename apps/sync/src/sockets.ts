import type { FastifyInstance } from 'fastify'
import { clientMessage, type ServerMessage } from '@mirro/crdt'
import { WebSocketServer, WebSocket } from 'ws'
import type { Writer } from './writer.js'
import { Rejected, failure } from './failure.js'

export function sockets(
  app: FastifyInstance,
  writer: Writer,
  path: string,
  identify: (token: string) => string,
) {
  const server = new WebSocketServer({ noServer: true, maxPayload: 70000 })
  app.server.on('upgrade', (request, socket, head) => {
    if (request.url !== path) return socket.destroy()
    server.handleUpgrade(request, socket, head, (ws) => server.emit('connection', ws))
  })
  server.on('connection', (ws) => {
    const send = (message: ServerMessage) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
    }
    const publish = (data: Buffer | null) => {
      if (data) send({ kind: 'update', data: data.toString('base64') })
      else ws.close(1008, 'Access revoked')
    }
    const timer = setTimeout(() => ws.close(1008, 'Join required'), 5000)
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      clearTimeout(timer)
      writer.leave(publish)
    })
    let actor: string | undefined
    let pending = Promise.resolve()
    ws.on('message', (raw, binary) => {
      pending = pending
        .then(async () => {
          if (ws.readyState !== WebSocket.OPEN) return
          if (binary) throw new Rejected(400, 'INVALID_MESSAGE')
          const parsed = clientMessage.safeParse(JSON.parse(raw.toString()))
          if (!parsed.success) throw new Rejected(400, 'INVALID_MESSAGE')
          const message = parsed.data
          if (message.kind === 'join' && !actor) {
            actor = identify(message.token)
            await writer.join(actor, publish, (data, generation, editable) => {
              if (ws.readyState !== WebSocket.OPEN) throw new Rejected(400, 'CLOSED')
              clearTimeout(timer)
              send({ kind: 'state', data: data.toString('base64'), generation, editable })
            })
          } else if (message.kind === 'edit' && actor) {
            await writer.write(actor, message.id, {
              kind: 'socket',
              generation: message.generation,
              data: Buffer.from(message.data, 'base64'),
            })
            send({ kind: 'ack', id: message.id })
          } else throw new Rejected(401, 'JOIN_REQUIRED')
        })
        .catch((error: unknown) => {
          send({
            kind: 'error',
            code: error instanceof SyntaxError ? 'INVALID_MESSAGE' : failure(error).code,
          })
          ws.close(1008, 'Edit rejected')
        })
    })
  })
  app.addHook('preClose', async () => {
    for (const client of server.clients) client.terminate()
    server.close()
  })
}
