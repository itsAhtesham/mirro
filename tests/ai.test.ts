import { randomUUID } from 'node:crypto'
import { it, expect } from 'vitest'
import { validateOutput, type JobData } from '../packages/shared/src/index.js'
import { generate } from '../apps/worker/src/generate.js'
import { groq } from '../apps/worker/src/groq.js'

const a = { id: randomUUID(), text: 'Approve the change.' }
const b = { id: randomUUID(), text: 'Add tests.' }

it('refuses incomplete and repeated memberships, indirect object references and invented action items', () => {
  for (const items of [[0], [0, 0], [0, 3], [-1, 1]]) {
    expect(() =>
      validateOutput('cluster', { groups: [{ label: 'Work', items }] }, [a, b]),
    ).toThrow()
  }
  const nodes = [
    { label: 'API', shape: 'rect' },
    { label: 'Store', shape: 'ellipse' },
  ]
  for (const [from, to] of [
    [0, 0],
    [0, 3],
    [1, -1],
    [0.5, 1],
  ]) {
    expect(() =>
      validateOutput('diagram', { nodes, edges: [{ from, to, label: 'edge' }] }, []),
    ).toThrow()
  }
  expect(() =>
    validateOutput(
      'diagram',
      { nodes, edges: [{ from: 0, to: 1, label: 'edge' }], script: 'do something' },
      [],
    ),
  ).toThrow()
  expect(() =>
    validateOutput('summary', { summary: 'Plan', actions: [{ source: 0, quote: 'Add tests.' }] }, [
      a,
      b,
    ]),
  ).toThrow()
  expect(() =>
    validateOutput(
      'summary',
      { summary: 'Plan', actions: [{ source: 1, quote: 'Sam will deploy tomorrow.' }] },
      [a, b],
    ),
  ).toThrow()
})

it('limits grouping data to numbered text and keeps provider error details private', async () => {
  const rows: JobData = {
    request: { kind: 'cluster', ids: [a.id, b.id], id: randomUUID() },
    fingerprint: '0'.repeat(64),
    sources: [a, b],
  }
  const output = await generate(rows, async (kind, input) => {
    expect(kind).toBe('cluster')
    expect(input).toEqual([
      { index: 0, text: a.text },
      { index: 1, text: b.text },
    ])
    return { groups: [{ label: 'Testing', items: [0, 1] }] }
  })
  expect(validateOutput('cluster', output, rows.sources)).toEqual(output)
  const call = groq(
    'synthetic',
    undefined,
    async () => new Response('provider debug text', { status: 503 }),
  )
  await expect(call('cluster', [])).rejects.toMatchObject({
    code: 'PROVIDER_ERROR',
    temporary: true,
    message: 'PROVIDER_ERROR',
  })
})

it('bounds summary chunks and remaps local citations before reduction', async () => {
  const data: JobData = {
    request: { kind: 'summary', id: randomUUID() },
    fingerprint: '0'.repeat(64),
    sources: [a, b].map((row) => ({ ...row, text: 'z'.repeat(3000) + row.text })),
  }
  let seen = 0
  const raw = await generate(data, async (_kind, content) => {
    seen++
    if (seen <= 2)
      return { summary: 'A decision', actions: seen === 2 ? [{ source: 0, quote: b.text }] : [] }
    expect(content).toMatchObject({
      parts: [{ actions: [] }, { actions: [{ source: 1, quote: b.text }] }],
    })
    return { summary: 'A decision and test work.', actions: [{ source: 1, quote: b.text }] }
  })
  expect(seen).toBe(3)
  expect(validateOutput('summary', raw, data.sources)).toEqual(raw)
})

it('rejects a provider timeout and invalid response without using the network', async () => {
  const hung = groq('synthetic', undefined, async () => {
    throw new DOMException('Timed out', 'TimeoutError')
  })
  await expect(hung('summary', {})).rejects.toMatchObject({
    code: 'PROVIDER_TIMEOUT',
    temporary: true,
  })
  const invalid = groq('synthetic', undefined, async () =>
    Response.json({ choices: [{ message: { content: '{bad' } }] }),
  )
  await expect(invalid('summary', {})).rejects.toMatchObject({ code: 'INVALID_OUTPUT' })
})
