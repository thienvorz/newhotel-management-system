export type Role = 'CUSTOMER' | 'HOTEL_MANAGER' | 'ADMIN'

export interface User {
  email: string
  role: Role
}

const ROLES: readonly string[] = ['CUSTOMER', 'HOTEL_MANAGER', 'ADMIN'] satisfies Role[]

/** Reads who is signed in from the access token. Only decides what to show: the backend checks every request itself. */
export function userFrom(accessToken: string): User | null {
  try {
    const payload = accessToken.split('.')[1] ?? ''
    const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'))
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as { sub?: unknown; role?: unknown }
    if (typeof claims.sub !== 'string' || typeof claims.role !== 'string' || !ROLES.includes(claims.role)) return null
    return { email: claims.sub, role: claims.role as Role }
  } catch {
    return null
  }
}
