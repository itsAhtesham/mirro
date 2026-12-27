import { versionSummary, boardObject } from '@mirro/crdt'
import {
  aiJob,
  type AIRequest,
  commentReceipt,
  type CommentInput,
  discussion,
  inboxItem,
  boardInfo,
  workspace,
  boardAccess,
  issuedLink,
} from '@mirro/shared'

function problem(status: number, code: unknown) {
  if (code === 'AI_LIMIT') return 'Four jobs are already active. Wait for one to finish.'
  if (code === 'AI_CONFLICT')
    return 'Someone edited the result or linked new content to it. Review the affected objects before changing them.'
  if (code === 'EMPTY_INPUT') return 'Add some board text before requesting a summary.'
  if (code === 'SELECT_STICKIES') return 'Select 2–32 sticky notes that contain text.'
  if (code === 'INPUT_TOO_LARGE') return 'Choose fewer or shorter notes for this job.'
  if (code === 'STALE_BOARD_REVISION') return 'The board changed. Refresh and try again.'
  if (code === 'AI_UNAVAILABLE') return 'This job is unavailable.'
  if (status === 401) return 'Your session ended. Sign in again.'
  if (status === 403) return 'You don’t have permission for this action.'
  if (code === 'MENTION_UNAVAILABLE') return 'Choose someone who still has access to this board.'
  if (code === 'DISCUSSION_UNAVAILABLE')
    return 'The object or discussion is unavailable. Refresh the board.'
  if (code === 'DUPLICATE_OPERATION')
    return 'That comment was already submitted with different details.'
  if (status === 404) return 'This invitation has expired, been revoked or already been used.'
  if (code === 'LAST_OWNER') return 'Make someone else an owner first.'
  if (code === 'ALREADY_MEMBER')
    return 'You already have access. Open this board from your workspaces.'
  if (status === 400) return 'Check the details and try again.'
  return 'Could not complete the request. Please try again.'
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'Please try again.'
}

export function workspaceApi(token: string, expired: () => void) {
  async function send(path: string, method = 'GET', input?: unknown): Promise<unknown> {
    const response = await fetch('/api/' + path, {
      method,
      headers: {
        authorization: 'Bearer ' + token,
        ...(input ? { 'content-type': 'application/json' } : {}),
      },
      ...(input ? { body: JSON.stringify(input) } : {}),
      signal: AbortSignal.timeout(8000),
    }).catch(() => {
      throw new Error('Could not reach Mirro. Check your connection and try again.')
    })
    if (response.status === 204) return
    const body: unknown = await response.json().catch(() => null)
    if (response.status === 401) expired()
    if (!response.ok)
      throw new Error(
        problem(
          response.status,
          body && typeof body === 'object' && 'error' in body ? body.error : null,
        ),
      )
    return body
  }
  return {
    list: async () => workspace.array().parse(await send('workspaces')),
    create: async (name: string) => workspace.parse(await send('workspaces', 'POST', { name })),
    boards: async (id: string) =>
      boardInfo.array().parse(await send('workspaces/' + id + '/boards')),
    createBoard: async (id: string, title: string) =>
      boardInfo.parse(await send('workspaces/' + id + '/boards', 'POST', { title })),
    board: async (id: string) => boardInfo.parse(await send('boards/' + id)),
    versions: async (id: string) => {
      const result = await send('boards/' + id + '/versions')
      if (!result || typeof result !== 'object' || !('versions' in result))
        throw new Error('Version history unavailable')
      return versionSummary.array().parse(result.versions)
    },
    preview: async (id: string, key: string) => {
      const result = await send('boards/' + id + '/versions/' + key)
      if (!result || typeof result !== 'object' || !('objects' in result))
        throw new Error('Preview unavailable')
      return boardObject.array().parse(result.objects)
    },
    save: (id: string, label: string) => send('boards/' + id + '/versions', 'POST', { label }),
    restore: (id: string, key: string) =>
      send('boards/' + id + '/versions/' + key + '/restore', 'POST'),
    aiJobs: async (board: string) =>
      aiJob.array().parse(await send('boards/' + board + '/ai/jobs')),
    aiStart: async (board: string, input: AIRequest) =>
      aiJob.parse(await send('boards/' + board + '/ai/jobs', 'POST', input)),
    aiChange: async (board: string, id: string, action: 'retry' | 'cancel' | 'undo') => {
      const path = action === 'undo' ? 'actions' : 'jobs'
      return aiJob.parse(
        await send('boards/' + board + '/ai/' + path + '/' + id + '/' + action, 'POST'),
      )
    },
    discussion: async (id: string) => discussion.parse(await send('boards/' + id + '/threads')),
    comment: async (
      target: { objectId: string; board: string } | { threadId: string },
      input: CommentInput,
    ) => {
      const response =
        'threadId' in target
          ? await send('threads/' + target.threadId + '/comments', 'POST', input)
          : await send('boards/' + target.board + '/threads', 'POST', {
              ...input,
              objectId: target.objectId,
            })
      return commentReceipt.parse(response)
    },
    inbox: async () => inboxItem.array().parse(await send('notifications')),
    readMention: (id: string) => send('notifications/' + id, 'PATCH'),
    access: async (id: string) => boardAccess.parse(await send('boards/' + id + '/access')),
    issue: async (id: string, role: string) =>
      issuedLink.parse(await send('boards/' + id + '/links', 'POST', { role })),
    revoke: (id: string, link: string) => send('boards/' + id + '/links/' + link, 'DELETE'),
    accept: async (token: string) =>
      boardInfo.parse(await send('invitations/accept', 'POST', { token })),
    setRole: (id: string, user: string, role: string) =>
      send('boards/' + id + '/members/' + user, 'PATCH', { role }),
  }
}
export type WorkspaceApi = ReturnType<typeof workspaceApi>
