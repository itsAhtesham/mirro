import { z } from 'zod'

const text = z.string().refine((value) => !value.includes('\0') && !/\p{Surrogate}/u.test(value))
const email = z.string().trim().max(254).pipe(z.email())
export const minimumPasswordLength = 15
export const maximumPasswordLength = 128
const password = text.refine((value) => {
  const length = Array.from(value).length
  return (
    length >= minimumPasswordLength && length <= maximumPasswordLength && value.trim().length > 0
  )
})

export const loginInput = z.strictObject({ email, password })
export const registrationInput = loginInput.extend({
  displayName: z.string().trim().min(1).max(64).pipe(text),
})
// A separate token namespace keeps evaluation credentials out of account routes.
export const evalToken = z.string().regex(/^eval_[a-f0-9]{64}$/)
export const sessionToken = z.string().regex(/^[a-f0-9]{64}$/)
export function bearerToken(header: string | undefined) {
  const match = /^Bearer ([a-f0-9]{64})$/i.exec(header ?? '')
  return sessionToken.safeParse(match?.[1]).data
}

export const accountSession = z.strictObject({
  token: sessionToken,
  expiresAt: z.iso.datetime(),
  user: z.strictObject({ id: z.uuid(), email, displayName: z.string() }),
  board: z.uuid().nullable(),
})
export type AccountSession = z.infer<typeof accountSession>

export const evaluationSession = z.strictObject({
  board_id: z.uuid(),
  owner_token: evalToken,
  editor_token: evalToken,
  commenter_token: evalToken,
  viewer_token: evalToken,
})
export type EvaluationSession = z.infer<typeof evaluationSession>
