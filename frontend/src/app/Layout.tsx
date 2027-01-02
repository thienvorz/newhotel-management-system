import { useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router'
import { logout } from '../session/session.ts'
import { useProfile } from '../account/queries.ts'
import type { User } from '../session/user.ts'
import { useUser } from '../session/useUser.ts'
import { Avatar } from '../ui/Avatar.tsx'
import { LINKS } from './roles.ts'

const linkClass = 'inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-medium text-white sm:px-3 hover:bg-navy-800'

function AccountLink({ user }: { user: User }) {
  const { data: profile } = useProfile(user.email)
  const name = profile?.fullName ?? user.email
  return (
    <NavLink to="/account" className={`${linkClass} gap-2`}>
      <Avatar name={name} photoId={profile?.photoId} size="small" />
      <span className="sr-only">Account: </span>
      <span className="max-w-40 truncate max-md:sr-only">{name}</span>
    </NavLink>
  )
}

export function Layout() {
  const user = useUser()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)
  const firstPage = useRef(pathname)
  const [leaving, setLeaving] = useState(false)

  // A new page announces nothing by itself in a single-page app: move the focus there, as a page load would.
  // Before the effects of the page itself, which may have something better to focus, such as a message.
  useLayoutEffect(() => {
    if (firstPage.current === pathname) return
    firstPage.current = ''
    main.current?.focus({ preventScroll: true })
  }, [pathname])

  async function signOut() {
    setLeaving(true)
    try {
      await logout()
      await navigate('/')
    } finally {
      setLeaving(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:m-2 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">
        Skip to main content
      </a>
      <header className="bg-navy-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 px-4 py-2">
          <Link to="/" className="inline-flex min-h-11 items-center text-xl font-bold tracking-tight">
            Stay<span className="text-orange-400">Now</span>
          </Link>
          <nav aria-label="Main" className="flex flex-wrap items-center gap-1">
            <NavLink to="/hotels" end className={linkClass}>
              Find a room
            </NavLink>
            <NavLink to="/flash-sales" className={linkClass}>
              Flash sales
            </NavLink>
            {user ? (
              <>
                {LINKS[user.role].map(({ to, label }) => (
                  <NavLink key={to} to={to} end={to === '/admin'} className={linkClass}>
                    {label}
                  </NavLink>
                ))}
                <AccountLink user={user} />
                <button type="button" className={linkClass} onClick={() => void signOut()} disabled={leaving}>
                  Sign out
                </button>
              </>
            ) : (
              <>
                <NavLink to="/register" className={linkClass}>
                  Register
                </NavLink>
                <NavLink to="/sign-in" className={linkClass}>
                  Sign in
                </NavLink>
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 py-6 text-center text-sm text-slate-600">StayNow is a demo project and takes no real payments.</footer>
      <ScrollRestoration />
    </div>
  )
}
