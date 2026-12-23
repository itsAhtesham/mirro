import {
  accountSession,
  loginInput,
  registrationInput,
  minimumPasswordLength,
  maximumPasswordLength,
} from '@mirro/shared'

export async function signIn(form: FormData, register: boolean) {
  const schema = register ? registrationInput : loginInput
  const parsed = schema.safeParse(Object.fromEntries(form))
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0]
    if (field === 'displayName') return 'Enter a name of up to 64 characters.'
    if (field === 'email') return 'Enter a valid email address.'
    return `Use a password of ${minimumPasswordLength} to ${maximumPasswordLength} characters.`
  }
  try {
    const response = await fetch(register ? '/api/auth/register' : '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed.data),
      signal: AbortSignal.timeout(10000),
    })
    if (response.status === 409) return 'This email is already registered. Sign in instead.'
    if (response.status === 401) return 'The email or password is incorrect.'
    if (response.status === 429) return 'Too many attempts. Please wait a minute.'
    if (!response.ok) return 'Could not open your account. Please try again.'
    return accountSession.parse(await response.json())
  } catch {
    return 'Could not reach Mirro. Check your connection and try again.'
  }
}

export async function signOut(token: string) {
  try {
    const response = await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(10000),
    })
    return response.status === 204 || response.status === 401
  } catch {
    return false
  }
}

export async function restore() {
  const response = await fetch('/api/auth/restore', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
  })
  if (response.status === 401) return
  if (!response.ok) throw new Error('Session unavailable')
  return accountSession.parse(await response.json())
}
