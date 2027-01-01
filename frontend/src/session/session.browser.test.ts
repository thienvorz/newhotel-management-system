import { delay, http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { api } from '../api/client.ts'
import { server } from '../test/server.ts'
import { accessToken } from '../test/tokens.ts'
import { changePassword, currentUser, loadSession, logout, refresh } from './session.ts'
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

describe('changing the password', () => {
  const request = { currentPassword: 'old-password', newPassword: 'new-password' }
  const session = (serial: number) => ({ accessToken: accessToken(serial), refreshToken: `r${serial}`, tokenType: 'Bearer', expiresInMs: 1 })
  const stored = async () => (await readTokens())?.refreshToken

  /** Like AuthService: every earlier session ends, and the answer starts a new one. */
  function changing(state: ReturnType<typeof backend>, answer: () => Promise<Response> | Response = () => HttpResponse.json(session(state.serial))) {
    const sent = { count: 0 }
    server.use(
      http.put('/api/v1/me/password', async ({ request }) => {
        sent.count++
        if (request.headers.get('Authorization') !== `Bearer ${accessToken(state.serial)}`) return new HttpResponse(null, { status: 401 })
        state.serial += 10
        return answer()
      }),
    )
    return sent
  }

  it('renews an expired access token first and keeps the new session', async () => {
    const sent = changing(backend())
    await changePassword(request)
    expect(sent.count).toBe(2)
    expect(await stored()).toBe('r12')
    expect((await mine()).response.status).toBe(200)
  })

  it('makes other requests wait, which would otherwise end the session', async () => {
    const state = backend()
    await refresh(expired)
    changing(state, async () => {
      await delay(150)
      return HttpResponse.json(session(state.serial))
    })
    const change = changePassword(request)
    await delay(50)
    const other = mine() // its token has just stopped working
    await change
    expect((await other).response.status).toBe(200)
    expect(state.refreshes).toBe(1)
  })

  it('keeps the session if the current password is wrong', async () => {
    backend()
    server.use(http.put('/api/v1/me/password', () => HttpResponse.json({ status: 422 }, { status: 422 })))
    await expect(changePassword(request)).rejects.toMatchObject({ status: 422 })
    expect(await stored()).toBe('r1')
  })

  it('signs in with the new password if the answer got lost', async () => {
    const state = backend()
    await refresh(expired)
    changing(state, () => HttpResponse.error())
    server.use(http.post('/api/v1/auth/login', () => HttpResponse.json(session(state.serial))))
    await changePassword(request)
    expect(await stored()).toBe('r12')
  })

  it('reports the failure if the password did not change', async () => {
    backend()
    server.use(
      http.put('/api/v1/me/password', () => HttpResponse.error()),
      http.post('/api/v1/auth/login', () => new HttpResponse(null, { status: 401 })),
    )
    await expect(changePassword(request)).rejects.toThrow()
    expect(await stored()).toBe('r1')
  })

  it('does not change the password of someone who signed in from another tab', async () => {
    const sent = changing(backend())
    await writeTokens({ accessToken: accessToken(9, 'binh@example.com'), refreshToken: 'other' })
    await expect(changePassword(request)).rejects.toMatchObject({ status: 401 })
    expect(sent.count).toBe(0)
    expect(currentUser()?.email).toBe('binh@example.com')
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
