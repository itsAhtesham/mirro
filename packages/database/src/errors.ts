const messages = {
  AI_UNAVAILABLE: 'Job unavailable',
  AI_CONFLICT: 'Later edits need review',
  AI_LIMIT: 'Too many active jobs',
  AI_CANCELLED: 'Job cancelled',
  DISCUSSION_UNAVAILABLE: 'Discussion unavailable',
  MENTION_UNAVAILABLE: 'Mention unavailable',
  VERSION_UNAVAILABLE: 'Version unavailable',
  LAST_OWNER: 'Keep at least one board owner',
  LINK_UNAVAILABLE: 'Invitation is unavailable',
  ALREADY_MEMBER: 'Already a board member',
  UNAUTHORIZED: 'Session unavailable',
  BOARD_EDIT_DENIED: 'Board edit denied',
  STALE_BOARD_REVISION: 'Stale board revision',
  DUPLICATE_OPERATION: 'Operation already recorded on this board',
}

export type StorageErrorCode = keyof typeof messages

export class StorageError extends Error {
  constructor(readonly code: StorageErrorCode) {
    super(messages[code])
    this.name = 'StorageError'
  }
}
