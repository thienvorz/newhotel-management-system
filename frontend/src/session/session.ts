import { ApiFailure, isAnswer, toFailure } from '../api/failure.ts'
import type { components } from '../api/schema'
import { oneAtATime } from '../lib/lock.ts'
import { deleteTokens, readTokens, writeTokens, type Tokens } from './store.ts'
import { userFrom, type User } from './user.ts'

type Schemas = components['schemas']

const LOCK = 'hotel-session'
const TIMEOUT_MS = 20_000

/** This tab's copy, for rendering and for request headers. The one in IndexedDB decides. */
let tokens: Tokens | null = null
let user: User | null = null

const listeners = new Set<() => void>()
const channel = new BroadcastChannel('hotel-session')

export const currentUser = () => user
export const currentTokens = () => tokens

export function onSessionChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function show(next: Tokens | null) {
  const nextUser = next && userFrom(next.accessToken)
  tokens = nextUser ? next : null
  // Keep the same object after a refresh, so that nothing renders again.
  if (nextUser?.email === user?.email && nextUser?.role === user?.role) return
  user = nextUser
  listeners.forEach((listener) => listener())
}

/** Takes over what another tab did. Call before the first render. */
export async function loadSession(): Promise<void> {
  try {
    show((await readTokens()) ?? null)
  } catch {
    show(null) // storage is blocked; browsing still works
  }
}

channel.onmessage = () => void loadSession()
// A tab that was frozen or in the back/forward cache may have missed the message.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void loadSession()
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void loadSession()
  })
}

async function save(next: Tokens | null) {
  if (next) await writeTokens({ accessToken: next.accessToken, refreshToken: next.refreshToken })
  else await deleteTokens()
  show(next)
  channel.postMessage('changed')
}

const exclusively = <T>(action: () => Promise<T>) => oneAtATime(LOCK, action)

function post(path: string, body: unknown, init?: RequestInit) {
  return fetch(`/api/v1/auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    ...init,
  })
}

async function start(path: 'login' | 'register', body: unknown): Promise<User> {
  const response = await post(path, body)
  if (!response.ok) throw await toFailure(response)
  const next = (await response.json()) as Schemas['AuthResponse']
  await exclusively(() => save(next))
  if (!user) throw new Error('The server sent a token this app does not understand')
  return user
}

export const login = (request: Schemas['LoginRequest']) => start('login', request)
export const register = (request: Schemas['RegisterRequest']) => start('register', request)

/**
 * Replaces an access token the server rejected. A refresh token works once, and using it again
 * ends every session of the user, so only the first tab to get here may send it; the others find
 * new tokens in the store. Returns null if the session is over.
 *
 * If the connection breaks we can't know whether the server already replaced the token. The old
 * one is kept: trying it again is the only way to find out.
 */
export function refresh(rejectedAccessToken: string): Promise<Tokens | null> {
  return exclusively(async () => {
    const stored = (await readTokens()) ?? null
    if (!stored || stored.accessToken !== rejectedAccessToken) {
      show(stored)
      return stored
    }
    return renew(stored)
  })
}

/** Only while holding the lock. */
async function renew(stored: Tokens): Promise<Tokens | null> {
  const response = await post('refresh', { refreshToken: stored.refreshToken }, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (response.status === 401) {
    await save(null)
    return null
  }
  return accept(response)
}

async function accept(response: Response): Promise<Tokens> {
  if (!response.ok) throw await toFailure(response)
  const next = (await response.json()) as Schemas['AuthResponse']
  await save(next)
  return next
}

/**
 * The server ends every session of the user, this one too, and answers with tokens for a new one.
 * Holds the lock all along: a tab refreshing in between would find its token gone and sign out.
 */
export function changePassword(request: Schemas['ChangePasswordRequest']): Promise<void> {
  return exclusively(async () => {
    const email = user?.email
    const send = (tokens: Tokens) =>
      fetch('/api/v1/me/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.accessToken}` },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })

    const stored = await readTokens()
    if (!email || !stored || userFrom(stored.accessToken)?.email !== email) {
      show(stored ?? null) // signed out, or in as someone else, from another tab
      throw new ApiFailure(401, null, null)
    }
    try {
      let response = await send(stored)
      if (response.status === 401) {
        const next = await renew(stored)
        if (next) response = await send(next)
      }
      await accept(response)
    } catch (error) {
      if (isAnswer(error)) throw error
      // The answer got lost, and the password may have changed: then this session is over, and
      // the new password works.
      const signedIn = await post('login', { email, password: request.newPassword }, { signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null)
      if (!signedIn?.ok) throw error
      await accept(signedIn)
    }
  })
}

/** Signs out every tab. Waits for a running refresh, which would otherwise bring the session back. */
export async function logout(): Promise<void> {
  const ended = await exclusively(async () => {
    const stored = await readTokens()
    await save(null)
    return stored
  })
  if (!ended) return
  // Signed out here even if this fails; then the token stays valid on the server until it expires.
  await post('logout', { refreshToken: ended.refreshToken }, { keepalive: true }).catch(() => undefined)
}
