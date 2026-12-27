import { evalToken, sessionToken, role } from '@mirro/shared'
import { z } from 'zod'

export const textLimit = 4096
export const maxFrameBytes = 70000
const maxEncodedUpdate = 65536
export const coordinateLimit = 100000
const coordinate = z.number().min(-coordinateLimit).max(coordinateLimit)
export const minDimension = 80
export const maxDimension = 2000
const dimension = z.number().min(minDimension).max(maxDimension)

// In Unicode mode a surrogate pair is one code point. Only unpaired halves match.
const validText = z.string().refine((value) => !/\p{Surrogate}/u.test(value), 'Invalid Unicode')
const uuid = z.uuid().toLowerCase()
export const operationId = uuid
export const objectId = uuid

// Concurrent insertions can exceed the input limit. Preserve the entire merged text.
export const storedObject = z.strictObject({
  id: objectId,
  type: z.enum(['sticky', 'rect', 'ellipse', 'text', 'connector', 'frame']),
  x: coordinate,
  y: coordinate,
  w: dimension,
  h: dimension,
  text: validText,
  from: objectId.optional(),
  to: objectId.optional(),
})
// A projected connector can be horizontal, vertical or span the entire board.
const span = z
  .number()
  .min(0)
  .max(2 * coordinateLimit)
export const boardObject = z.union([
  storedObject,
  storedObject.extend({
    type: z.literal('connector'),
    from: objectId,
    to: objectId,
    w: span,
    h: span,
  }),
])
export const sticky = storedObject.extend({ type: z.literal('sticky') })
export const noteInput = storedObject
  .omit({ id: true })
  .extend({ text: validText.max(textLimit) })
  .refine(validLinks, 'Only connectors can link two different objects')

export function validLinks(note: Pick<Note, 'type' | 'from' | 'to'>) {
  if (note.from === undefined && note.to === undefined) return true
  return note.type === 'connector' && !!note.from && !!note.to && note.from !== note.to
}
export const boardPatch = storedObject
  .omit({ id: true, type: true, from: true, to: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0)
export const notePatch = boardPatch.refine(({ text }) => !text || text.length <= textLimit)
export type Note = z.infer<typeof storedObject>
export type Patch = z.infer<typeof notePatch>

export const cursorPoint = z.strictObject({ x: coordinate, y: coordinate })
export type CursorPoint = z.infer<typeof cursorPoint>
const peer = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(128),
  point: cursorPoint.nullable(),
})
export type Peer = z.infer<typeof peer>
export const clientMessage = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('cursor'), point: cursorPoint.nullable() }),
  z.strictObject({
    kind: z.literal('join'),
    presence: z.boolean().optional(),
    token: z.union([sessionToken, evalToken, z.uuid()]),
  }),
  z.strictObject({
    kind: z.literal('edit'),
    id: operationId,
    generation: z.int().positive(),
    data: z.base64().min(4).max(maxEncodedUpdate),
  }),
])
export const serverMessage = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('peer'), peer }),
  z.strictObject({ kind: z.literal('leave'), id: z.uuid() }),
  z.strictObject({
    kind: z.literal('state'),
    generation: z.int().positive(),
    role,
    data: z.base64(),
  }),
  z.strictObject({ kind: z.literal('update'), data: z.base64() }),
  z.strictObject({ kind: z.literal('ack'), id: operationId }),
  z.strictObject({ kind: z.literal('error'), code: z.string() }),
])
export type ServerMessage = z.infer<typeof serverMessage>

export const versionInput = z.strictObject({
  label: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((label) => !label.includes('\0')),
})
export const versionSummary = z.strictObject({
  id: objectId,
  label: z.string(),
  createdAt: z.iso.datetime(),
  generation: z.int().positive(),
  sequence: z.int().nonnegative(),
  actorId: objectId,
})
export type VersionSummary = z.infer<typeof versionSummary>

export const savedReplica = z
  .strictObject({
    generation: z.int().positive(),
    role,
    snapshot: z.instanceof(Uint8Array),
    pending: z.array(
      z.tuple([operationId, z.strictObject({ frame: z.string(), ids: z.array(objectId) })]),
    ),
    draft: z.array(boardObject),
  })
  .refine((value) =>
    value.pending.every(([id, edit]) => {
      try {
        const message = clientMessage.parse(JSON.parse(edit.frame))
        return (
          message.kind === 'edit' && message.id === id && message.generation === value.generation
        )
      } catch {
        return false
      }
    }),
  )
export type SavedReplica = z.infer<typeof savedReplica>
