import { Link, Navigate, Outlet, useLocation } from 'react-router'
import { useUser } from '../session/useUser.ts'
import type { Role } from '../session/user.ts'
import { buttonClass, Notice } from '../ui/controls.tsx'
import { HOME } from './roles.ts'

/** Where to go after signing in, if the role fits: someone else may sign in on this device. */
export interface ReturnTo {
  path: string
  roles: Role[]
}

/** Keeps people out of pages they have no use for. The data behind them is guarded by the backend. */
export function RequireRole({ roles }: { roles: Role[] }) {
  const user = useUser()
  const location = useLocation()
  if (!user) return <Navigate to="/sign-in" replace state={{ path: location.pathname + location.search, roles } satisfies ReturnTo} />
  if (!roles.includes(user.role)) {
    return (
      <Notice wholePage title="This page is not for your account" action={<Link to={HOME[user.role]} className={buttonClass()}>Go to my page</Link>}>
        You are signed in as {user.email}.
      </Notice>
    )
  }
  return <Outlet />
}
