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
  if (v.password.length < 8) errors.password = 'Use at least 8 characters.'
  // BCrypt reads only 72 bytes, and a letter like "ế" takes three.
  else if (new TextEncoder().encode(v.password).length > 72) errors.password = 'This password is too long.'
  return errors
}
