import { queryOptions } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import { ApiFailure, isAnswer } from '../api/failure.ts'
import type { components } from '../api/schema'
import type { Trip } from './queries.ts'

export type MyReview = components['schemas']['MyReviewResponse']
export interface Draft {
  rating: number
  comment: string
}

const TIMEOUT_MS = 15_000
const timeout = () => AbortSignal.timeout(TIMEOUT_MS)
const params = (id: number) => ({ path: { id } })

export const hasLeft = ({ status }: Trip) => status === 'CHECKED_OUT' || status === 'COMPLETED'

const read = (id: number, signal = timeout()) => unwrap(api.GET('/api/v1/reservations/{id}/review', { params: params(id), signal }))

export const myReviewQuery = (email: string, id: number) =>
  queryOptions({ queryKey: ['trips', email, id, 'review'], queryFn: ({ signal }) => read(id, signal) })

/** "changed": not saved, as the review is no longer what the form started from. */
export type Sent = { kind: 'saved' | 'changed'; now: MyReview }

/**
 * Sends a new review, or a change to the given version. Safe to repeat: the backend keeps one review
 * per booking, and one that arrived although its answer got lost is recognised.
 */
export async function sendReview(id: number, draft: Draft, version: number | null): Promise<Sent> {
  const body = { rating: draft.rating, comment: draft.comment.trim(), ...(version !== null && { version }) }
  const request = { params: params(id), body, signal: timeout() }
  try {
    const call = version === null ? api.POST('/api/v1/reservations/{id}/review', request) : api.PUT('/api/v1/reservations/{id}/review', request)
    return { kind: 'saved', now: await unwrap(call) }
  } catch (error) {
    // 404: the review was deleted in another tab.
    if (isAnswer(error) && error.status !== 409 && error.status !== 404) throw error
    const now = await read(id).catch(() => null)
    if (!now) throw error
    if (now.review?.rating === body.rating && now.review.comment === body.comment) return { kind: 'saved', now }
    if (isAnswer(error)) return { kind: 'changed', now }
    throw error
  }
}

export async function deleteReview(id: number): Promise<MyReview> {
  try {
    return await unwrap(api.DELETE('/api/v1/reservations/{id}/review', { params: params(id), signal: timeout() }))
  } catch (error) {
    if (isAnswer(error) && !(error instanceof ApiFailure && error.status === 404)) throw error
    const now = await read(id).catch(() => null)
    if (now?.deleted) return now
    throw error
  }
}
