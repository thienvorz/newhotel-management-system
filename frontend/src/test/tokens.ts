import type { Role } from '../session/user.ts'

/** Looks like the backend's access token. The serial makes each one different. */
export function accessToken(serial: number, email = 'an@example.com', role: Role = 'CUSTOMER'): string {
  const encode = (value: object) => btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  return `${encode({ alg: 'HS256' })}.${encode({ sub: email, role, serial })}.signature`
}
