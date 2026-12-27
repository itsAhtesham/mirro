import { validateOutput, type JobData } from '@mirro/shared'
import { type Generate, ProviderFailure } from './groq.js'

// Object UUIDs and board coordinates stay local. The model sees numbered text only.
export async function generate(job: JobData, call: Generate) {
  const { request, sources } = job
  if (request.kind === 'diagram') return call('diagram', { prompt: request.prompt })
  const rows = sources.map((item, index) => ({ index, text: item.text }))
  if (request.kind === 'cluster') return call('cluster', rows)
  const chunks: (typeof rows)[] = []
  let size = 0
  for (const row of rows) {
    const length = JSON.stringify(row).length
    if (!chunks.length || size + length > 5400) {
      chunks.push([])
      size = 0
    }
    chunks.at(-1)?.push(row)
    size += length
  }
  if (chunks.length === 1) return call('summary', rows)
  // Map chunk-local references back to original indices before the final reduction.
  const parts = []
  for (const chunk of chunks) {
    const local = chunk.map((row, index) => ({ index, text: row.text }))
    const scoped = chunk.map((row) => sources[row.index]).filter((item) => !!item)
    const result = validateOutput('summary', await call('summary', local), scoped)
    if (!('actions' in result)) throw new ProviderFailure('INVALID_OUTPUT')
    parts.push({
      summary: result.summary,
      actions: result.actions.map((a) => ({ source: chunk[a.source]?.index, quote: a.quote })),
    })
  }
  if (JSON.stringify(parts).length > 10000) throw new ProviderFailure('SUMMARY_TOO_LARGE')
  return call('summary', {
    parts,
    rule: 'Use original source numbers from the supplied actions. Copy only their exact quotes.',
  })
}
