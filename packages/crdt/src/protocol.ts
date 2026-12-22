import { z } from 'zod'

const coordinate = z.number().min(-100000).max(100000)
const dimension = z.number().min(80).max(2000)
export const noteInput = z.strictObject({
  type: z.literal('sticky'),
  x: coordinate,
  y: coordinate,
  w: dimension,
  h: dimension,
  text: z.string().max(4096),
})
export const sticky = noteInput.extend({ id: z.uuid() })
export const notePatch = noteInput
  .omit({ type: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0)
export type Note = z.infer<typeof sticky>
export type Patch = z.infer<typeof notePatch>

export const role = z.enum(['owner', 'editor', 'viewer'])
export type Role = z.infer<typeof role>
export const session = z.strictObject({ board: z.uuid(), token: z.uuid() })
export const operationId = z.uuid()
export const clientMessage = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('join'), token: z.uuid() }),
  z.strictObject({
    kind: z.literal('edit'),
    id: operationId,
    generation: z.int().positive(),
    data: z.base64().min(4).max(65536),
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
