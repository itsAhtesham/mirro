import { z } from 'zod'

export const textLimit = 4096
export const maxFrameBytes = 70000
const maxEncodedUpdate = 65536
const coordinateLimit = 100000
const coordinate = z.number().min(-coordinateLimit).max(coordinateLimit)
const dimension = z.number().min(80).max(2000)

// In Unicode mode a surrogate pair is one code point. Only unpaired halves match.
const validText = z.string().refine((value) => !/\p{Surrogate}/u.test(value), 'Invalid Unicode')
const uuid = z.uuid().toLowerCase()
export const operationId = uuid
export const objectId = uuid

// Concurrent insertions can exceed the input limit. Preserve the entire merged text.
export const sticky = z.strictObject({
  id: objectId,
  type: z.literal('sticky'),
  x: coordinate,
  y: coordinate,
  w: dimension,
  h: dimension,
  text: validText,
})
export const noteInput = sticky.omit({ id: true }).extend({ text: validText.max(textLimit) })
export const boardPatch = sticky
  .omit({ id: true, type: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0)
export const notePatch = boardPatch.refine(({ text }) => !text || text.length <= textLimit)
export type Note = z.infer<typeof sticky>
export type Patch = z.infer<typeof notePatch>

export const role = z.enum(['owner', 'editor', 'viewer'])
export type Role = z.infer<typeof role>
export const session = z.strictObject({ board: uuid, token: z.uuid() })
export const clientMessage = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('join'), token: z.uuid() }),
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
    editable: z.boolean(),
    data: z.base64(),
  }),
  z.strictObject({ kind: z.literal('update'), data: z.base64() }),
  z.strictObject({ kind: z.literal('ack'), id: operationId }),
  z.strictObject({ kind: z.literal('error'), code: z.string() }),
])
export type ServerMessage = z.infer<typeof serverMessage>
