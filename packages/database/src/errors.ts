const messages = {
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
