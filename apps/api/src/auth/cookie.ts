import { sessionToken } from '@mirro/shared'

// Only /api/auth/restore authenticates by cookie. Board routes always require bearer credentials.
export function browserToken(cookie: string | undefined) {
  const value = cookie
    ?.split(';')
    .map((pair) => pair.trim())
    .find((pair) => pair.startsWith('mirro_session='))
  return sessionToken.safeParse(value?.slice('mirro_session='.length)).data
}

export function sessionCookie(origin: string, token: string, expiresAt: string) {
  const secure = origin.startsWith('https:') || process.env.NODE_ENV === 'production'
  return (
    'mirro_session=' +
    token +
    '; Path=/api/auth; HttpOnly; SameSite=Strict; Expires=' +
    new Date(expiresAt).toUTCString() +
    (secure ? '; Secure' : '')
  )
}
