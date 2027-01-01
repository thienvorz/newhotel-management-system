import { delay, http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { api } from '../api/client.ts'
import { server } from '../test/server.ts'
import { accessToken } from '../test/tokens.ts'
import { currentUser, loadSession, logout, refresh } from './session.ts'
import { deleteTokens, readTokens, writeTokens } from './store.ts'

/** Behaves like AuthService: each refresh token works once, and using one again ends every session. */
function backend({ refreshMs = 20 } = {}) {
  const state = { serial: 1, valid: true, refreshes: 0, loggedOut: [] as string[], bodies: [] as unknown[] }
  const rejected = () => HttpResponse.json({ status: 401, message: 'Please sign in again' }, { status: 401 })
  const allowed = (request: Request) => request.headers.get('Authorization') === `Bearer ${accessToken(state.serial)}`
  server.use(
    http.post('/api/v1/auth/refresh', async ({ request }) => {
      state.refreshes++
      const { refreshToken } = (await request.json()) as { refreshToken: string }
      if (!state.valid || refreshToken !== `r${state.serial}`) {
        state.valid = false
        return rejected()
      }
      state.serial++
      const next = { accessToken: accessToken(state.serial), refreshToken: `r${state.serial}`, tokenType: 'Bearer', expiresInMs: 1 }
      await delay(refreshMs)
      return HttpResponse.json(next)
    }),
    http.post('/api/v1/auth/logout', async ({ request }) => {
      state.loggedOut.push(((await request.json()) as { refreshToken: string }).refreshToken)
      return new HttpResponse(null, { status: 204 })
    }),
    http.get('/api/v1/reservations/me', ({ request }) => (allowed(request) ? HttpResponse.json([]) : rejected())),
    http.post('/api/v1/reservations', async ({ request }) => {
      state.bodies.push(await request.json())
      return allowed(request) ? HttpResponse.json({ id: 1 }) : rejected()
    }),
  )
  return state
}

const mine = () => api.GET('/api/v1/reservations/me')
const expired = accessToken(0)

beforeEach(async () => {
  await deleteTokens()
  await writeTokens({ accessToken: expired, refreshToken: 'r1' })
  await loadSession()
})

describe('an expired access token', () => {
  it('is replaced once, however many requests it fails', async () => {
    const state = backend()
    const results = await Promise.all(Array.from({ length: 10 }, mine))
    expect(results.map((r) => r.response.status)).toEqual(Array(10).fill(200))
    expect(state.refreshes).toBe(1)
    expect(await readTokens()).toEqual({ accessToken: accessToken(2), refreshToken: 'r2' })
  })

  it('is not replaced again if another tab has done it', async () => {
    const state = backend()
    state.serial = 5
    await writeTokens({ accessToken: accessToken(5), refreshToken: 'r5' }) // this tab was not told
    expect((await mine()).response.status).toBe(200)
    expect(state.refreshes).toBe(0)
  })

  it('does not lose the body of the request', async () => {
    const state = backend()
    const body = { roomId: 1, checkIn: '2027-02-01', checkOut: '2027-02-02', guests: 2, gateway: 'STRIPE' as const }
    expect((await api.POST('/api/v1/reservations', { body })).response.status).toBe(200)
    expect(state.bodies).toEqual([body, body])
  })

  it('does not send a request again as someone else', async () => {
    const state = backend()
    await writeTokens({ accessToken: accessToken(9, 'binh@example.com'), refreshToken: 'other' })
    const body = { roomId: 1, checkIn: '2027-02-01', checkOut: '2027-02-02', guests: 2, gateway: 'STRIPE' as const }
    expect((await api.POST('/api/v1/reservations', { body })).response.status).toBe(401)
    expect(state.bodies).toHaveLength(1)
    expect(currentUser()?.email).toBe('binh@example.com')
  })
})

describe('when refreshing fails', () => {
  it('signs out if the server refuses', async () => {
    const state = backend()
    state.valid = false
    expect((await mine()).response.status).toBe(401)
    expect(currentUser()).toBeNull()
    expect(await readTokens()).toBeUndefined()
  })

  it.each([
    ['the connection breaks', () => HttpResponse.error()],
    ['the server has a problem', () => new HttpResponse('<html>', { status: 502 })],
  ])('stays signed in if %s', async (_, answer) => {
    backend()
    server.use(http.post('/api/v1/auth/refresh', answer))
    await expect(mine()).rejects.toThrow()
    expect(currentUser()?.email).toBe('an@example.com')
    expect((await readTokens())?.refreshToken).toBe('r1')
  })
})

describe('signing out', () => {
  it('wins over a refresh that is under way, and ends the newest token', async () => {
    const state = backend({ refreshMs: 150 })
    const refreshing = refresh(expired)
    await delay(50)
    await logout()
    await refreshing
    expect(currentUser()).toBeNull()
    expect(await readTokens()).toBeUndefined()
    expect(state.loggedOut).toEqual(['r2'])
  })

  it('works without a connection', async () => {
    server.use(http.post('/api/v1/auth/logout', () => HttpResponse.error()))
    await logout()
    expect(currentUser()).toBeNull()
  })

  it('reaches a tab that is told by another', async () => {
    await deleteTokens()
    const other = new BroadcastChannel('hotel-session')
    other.postMessage('changed')
    await expect.poll(currentUser).toBeNull()
    other.close()
  })
})
