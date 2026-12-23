import { it, expect } from 'vitest'
import {
  canEdit,
  role,
  linkInput,
  boardInput,
  workspaceInput,
  acceptInput,
} from '../packages/shared/src/index.js'
import { browserToken, sessionCookie } from '../apps/api/src/auth/cookie.js'

it('limits object writes and share link grants independently', () => {
  expect(role.options.filter(canEdit)).toEqual(['owner', 'editor'])
  expect(linkInput.shape.role.options).toEqual(['editor', 'commenter', 'viewer'])
  expect(acceptInput.safeParse({ token: 'ab'.repeat(32), role: 'editor' }).success).toBe(false)
})
it.each([' ', 'x'.repeat(81), 'a\0b', '\ud800'])(
  'rejects invalid names on both resources',
  (name) => {
    expect(workspaceInput.safeParse({ name }).success).toBe(false)
    expect(boardInput.safeParse({ title: name }).success).toBe(false)
  },
)
it('scopes browser session recovery to auth routes and marks HTTPS cookies secure', () => {
  const token = 'ad'.repeat(32)
  const cookie = sessionCookie('https://mirro.example', token, new Date().toISOString())
  for (const flag of ['Path=/api/auth', 'HttpOnly', 'SameSite=Strict', 'Secure'])
    expect(cookie).toContain(flag)
  expect(browserToken('other=12; mirro_session=' + token)).toBe(token)
  expect(browserToken('mirro_session=bad')).toBeUndefined()
})
