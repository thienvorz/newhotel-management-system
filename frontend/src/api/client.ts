import createClient from 'openapi-fetch'
import { currentTokens, refresh } from '../session/session.ts'
import { userFrom } from '../session/user.ts'
import { failureFrom } from './failure.ts'
import type { paths } from './schema'

/** Adds the access token. On a 401, gets a new one and tries once more. */
export async function authFetch(request: Request): Promise<Response> {
  const tokens = currentTokens()
  const send = (accessToken?: string) => {
    const copy = request.clone() // a body can be sent only once
    if (accessToken) copy.headers.set('Authorization', `Bearer ${accessToken}`)
    return fetch(copy)
  }

  const response = await send(tokens?.accessToken)
  if (response.status !== 401 || !tokens) return response

  const next = await refresh(tokens.accessToken)
  // Someone else may have signed in from another tab. This request was not theirs.
  if (!next || userFrom(next.accessToken)?.email !== userFrom(tokens.accessToken)?.email) return response
  return send(next.accessToken)
}

export const api = createClient<paths>({ baseUrl: globalThis.location?.origin ?? '', fetch: authFetch })

/** The data, or an ApiFailure: TanStack Query expects errors to be thrown. */
export async function unwrap<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await call
  if (!response.ok) throw failureFrom(response, error)
  return data as T
}
