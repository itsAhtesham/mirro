import type { Note } from '@mirro/crdt'
export type Drawing = Omit<Note, 'id'>
export const requestTimeoutMs = 5000

export function isTemporary(status: number) {
  return status >= 500 || status === 408 || status === 429
}

// Keep the entire command until the server reports a definite outcome. The board
// may already contain this note when a lost response prompts a retry.
export function createRequest(drawing: Drawing) {
  return {
    id: crypto.randomUUID(),
    body: JSON.stringify(drawing),
    recorded: false,
    confirmed: false,
  }
}

export async function submitCreation(
  board: string,
  token: string,
  request: ReturnType<typeof createRequest>,
  generation?: number,
) {
  try {
    const response = await fetch(`/api/boards/${board}/objects`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + token,
        'idempotency-key': request.id,
        ...(generation ? { 'x-board-generation': String(generation) } : {}),
      },
      body: request.body,
      signal: AbortSignal.timeout(requestTimeoutMs),
    })
    if (response.ok) return 'created'
    if (response.status === 401) return 'unauthorized'
    if (isTemporary(response.status)) return 'retry'
    return 'denied'
  } catch {
    return 'retry'
  }
}
