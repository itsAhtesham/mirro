import { z } from 'zod'
import { resourceId } from './workspaces.js'

const bounded = (size: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(size)
    .refine((s) => !s.includes('\0') && !/\p{Surrogate}/u.test(s))
export const aiKind = z.enum(['cluster', 'diagram', 'summary'])
export type AIKind = z.infer<typeof aiKind>
const label = bounded(160)
const prompt = bounded(1200)
export const aiRequest = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('cluster'),
    id: resourceId,
    ids: resourceId.array().min(2).max(32),
  }),
  z.strictObject({ kind: z.literal('diagram'), id: resourceId, prompt }),
  z.strictObject({ kind: z.literal('summary'), id: resourceId }),
])
export type AIRequest = z.infer<typeof aiRequest>
const source = z.strictObject({ id: resourceId, text: z.string().min(1).max(4096) })
export const jobData = z.strictObject({
  request: aiRequest,
  sources: source.array().max(1000),
  fingerprint: z.string().length(64),
})
export type JobData = z.infer<typeof jobData>

const reference = z.int().nonnegative()
export const groups = z.strictObject({
  groups: z
    .array(z.strictObject({ label, items: reference.array().min(1).max(32) }))
    .min(1)
    .max(12),
})
export const diagram = z.strictObject({
  nodes: z
    .array(z.strictObject({ label, shape: z.enum(['rect', 'ellipse']) }))
    .min(2)
    .max(16),
  edges: z
    .array(z.strictObject({ from: reference, to: reference, label }))
    .min(1)
    .max(30),
})
export const summary = z.strictObject({
  summary: bounded(1200),
  actions: z.array(z.strictObject({ source: reference, quote: bounded(400) })).max(12),
})
// Groq strict mode handles the structural subset. Local bounds and references
// remain authoritative. Strip unsupported validation keywords from the wire schema.
export function providerSchema(kind: AIKind) {
  const spec = kind === 'cluster' ? groups : kind === 'diagram' ? diagram : summary
  const raw: unknown = JSON.parse(
    JSON.stringify(z.toJSONSchema(spec), (key, value: unknown) =>
      ['$schema', 'minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems'].includes(
        key,
      )
        ? undefined
        : value,
    ),
  )
  return raw
}
export const providerResponse = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().max(32000) }) })).min(1),
})
export type Result = z.infer<typeof groups> | z.infer<typeof diagram> | z.infer<typeof summary>

export function validateOutput(kind: AIKind, value: unknown, sources: JobData['sources']): Result {
  if (kind === 'cluster') {
    const output = groups.parse(value)
    const ids = output.groups.flatMap((group) => group.items)
    if (
      ids.length !== sources.length ||
      new Set(ids).size !== ids.length ||
      ids.some((i) => !sources[i])
    )
      throw new Error('Invalid partition')
    return output
  }
  if (kind === 'diagram') {
    const output = diagram.parse(value)
    const pairs = new Set<string>()
    for (const edge of output.edges) {
      const key = edge.from + ':' + edge.to
      if (
        edge.from === edge.to ||
        !output.nodes[edge.from] ||
        !output.nodes[edge.to] ||
        pairs.has(key)
      )
        throw new Error('Invalid edge')
      pairs.add(key)
    }
    return output
  }
  const output = summary.parse(value)
  if (output.actions.some((item) => !sources[item.source]?.text.includes(item.quote)))
    throw new Error('Unverified action item')
  return output
}

export const aiStage = z.enum([
  'queued',
  'reading',
  'generating',
  'validating',
  'applying',
  'completed',
  'failed',
  'stale',
  'cancelled',
])
export type AIStage = z.infer<typeof aiStage>
export const aiJob = z.strictObject({
  id: resourceId,
  boardId: resourceId,
  kind: aiKind,
  status: aiStage,
  requesterId: resourceId,
  generation: z.int().positive(),
  createdAt: z.iso.datetime(),
  attempts: z.int().nonnegative(),
  current: z.boolean(),
  error: z.string().nullable(),
  reversed: z.boolean(),
  affected: resourceId.array(),
})
export type AIJob = z.infer<typeof aiJob>
