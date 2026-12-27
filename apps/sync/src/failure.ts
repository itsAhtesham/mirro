import { StorageError } from '@mirro/database'

export class Rejected extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
  }
}

export function failure(error: unknown) {
  if (error instanceof Rejected) return error
  if (error instanceof StorageError && error.code === 'AI_UNAVAILABLE')
    return new Rejected(404, error.code)
  if (error instanceof StorageError && error.code === 'AI_LIMIT')
    return new Rejected(429, error.code)
  if (error instanceof StorageError && error.code === 'UNAUTHORIZED')
    return new Rejected(401, error.code)
  if (
    error instanceof StorageError &&
    (error.code === 'VERSION_UNAVAILABLE' || error.code === 'DISCUSSION_UNAVAILABLE')
  )
    return new Rejected(404, error.code)
  if (error instanceof StorageError)
    return new Rejected(error.code === 'BOARD_EDIT_DENIED' ? 403 : 409, error.code)
  return new Rejected(500, 'SYNC_UNAVAILABLE')
}
