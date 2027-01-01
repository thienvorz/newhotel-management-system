import { count } from '../lib/text.ts'
import type { components } from './schema'

type ApiError = components['schemas']['ApiError']

/** An answer other than 2xx. */
export class ApiFailure extends Error {
  readonly status: number
  readonly fieldErrors: Record<string, string>
  readonly retryAfterSeconds: number | null

  constructor(status: number, body: Partial<ApiError> | null, retryAfterSeconds: number | null) {
    super(body?.message ?? `HTTP ${status}`)
    this.name = 'ApiFailure'
    this.status = status
    this.fieldErrors = body?.fieldErrors ?? {}
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export function failureFrom(response: Response, body: unknown): ApiFailure {
  const seconds = Number(response.headers.get('Retry-After') ?? NaN)
  // nginx answers with HTML when the backend is down.
  const known = typeof body === 'object' && body !== null ? (body as Partial<ApiError>) : null
  return new ApiFailure(response.status, known, Number.isFinite(seconds) ? seconds : null)
}

export async function toFailure(response: Response): Promise<ApiFailure> {
  const body: unknown = await response.json().catch(() => null)
  return failureFrom(response, body)
}

/** Without an answer, or with one that says nothing about the request itself, it may have been carried out. */
export const isAnswer = (error: unknown): error is ApiFailure =>
  error instanceof ApiFailure && error.status < 500 && error.status !== 408 && error.status !== 429

/** What to tell the user. The backend's messages have no codes to rely on and were not written for customers, so they are not shown. */
export function describe(error: unknown): string {
  if (!(error instanceof ApiFailure)) return "We can't reach the server. Please check your connection and try again."
  if (error.status === 429) {
    const minutes = Math.ceil((error.retryAfterSeconds ?? 60) / 60)
    return `Too many attempts. Please try again in ${count(minutes, 'minute')}.`
  }
  if (error.status === 401) return 'Your session has ended. Please sign in again.'
  if (error.status === 403) return "You don't have permission to do this."
  if (error.status === 404) return "We couldn't find this."
  if (error.status >= 500) return 'Something went wrong on our side. Please try again in a few minutes.'
  return 'This request is not valid. Please check what you entered.'
}
