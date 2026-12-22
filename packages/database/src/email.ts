// Canonical storage key. Authentication handles address syntax and verification.
export function normalizeEmail(input: string): string {
  const email = input.trim().toLowerCase()
  if (!email || /\s/u.test(email)) throw new Error('Email cannot be empty or contain whitespace')
  return email
}
