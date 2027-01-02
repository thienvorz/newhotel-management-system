import type { Role } from '../session/user.ts'

export const HOME: Record<Role, string> = { CUSTOMER: '/', HOTEL_MANAGER: '/manage', ADMIN: '/admin' }

export const LINKS: Record<Role, { to: string; label: string }[]> = {
  CUSTOMER: [
    { to: '/my-bookings', label: 'My bookings' },
    { to: '/points', label: 'Points' },
  ],
  HOTEL_MANAGER: [{ to: '/manage', label: 'Manage' }],
  ADMIN: [
    { to: '/manage', label: 'Manage' },
    { to: '/admin', label: 'Dashboard' },
    { to: '/admin/points', label: 'Points' },
  ],
}
