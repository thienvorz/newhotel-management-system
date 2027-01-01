export type Errors = Partial<Record<'email' | 'password' | 'fullName', string>>

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function checkLogin(v: { email: string; password: string }): Errors {
  return {
    ...(!EMAIL.test(v.email) && { email: 'Enter a valid email address.' }),
    ...(!v.password && { password: 'Enter your password.' }),
  }
}

export function checkRegistration(v: { email: string; password: string; fullName: string }): Errors {
  const errors = checkLogin(v)
  if (!v.fullName.trim()) errors.fullName = 'Enter your full name.'
  const problem = passwordProblem(v.password)
  if (problem) errors.password = problem
  return errors
}

/** What is wrong with a new password. */
export function passwordProblem(password: string): string | undefined {
  if (password.length < 8) return 'Use at least 8 characters.'
  // BCrypt reads only 72 bytes, and a letter like "ế" takes three.
  if (new TextEncoder().encode(password).length > 72) return 'This password is too long.'
  return undefined
}
