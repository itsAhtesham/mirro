import { sessionToken, role } from '@mirro/shared'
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

export const clientMessage = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('join'), token: z.union([sessionToken, z.uuid()]) }),
  z.strictObject({
    kind: z.literal('edit'),
    id: operationId,
    generation: z.int().positive(),
    data: z.base64().min(4).max(maxEncodedUpdate),
  }),
])
export const serverMessage = z.discriminatedUnion('kind', [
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
