import { hash, verify } from '@node-rs/argon2'
import { randomBytes } from 'node:crypto'

// The pinned library defaults to Argon2id. Tests verify the encoded algorithm.
export function hashPassword(password: string) {
  return hash(password, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  })
}

// Unknown and passwordless accounts still pay the verification cost.
const dummyHash = hashPassword(randomBytes(32).toString('hex'))

export async function verifyPassword(stored: string | null | undefined, password: string) {
  const valid = await verify(stored ?? (await dummyHash), password)
  return Boolean(stored) && valid
}
