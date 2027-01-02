import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import { isAnswer } from '../api/failure.ts'
import type { components } from '../api/schema'
import { TIMEOUT_MS } from './queries.ts'

export type HotelReview = components['schemas']['HotelReviewResponse']

const timeout = () => AbortSignal.timeout(TIMEOUT_MS)

export const ratingQuery = (hotelId: number) =>
  queryOptions({
    queryKey: ['manage', hotelId, 'rating'],
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/manager/hotels/{hotelId}/rating', { params: { path: { hotelId } }, signal })),
  })

const readReviews = (hotelId: number, query: { before?: number; size?: number }, signal = timeout()) =>
  unwrap(api.GET('/api/v1/manager/hotels/{hotelId}/reviews', { params: { path: { hotelId }, query }, signal }))

export const reviewsQuery = (hotelId: number) =>
  infiniteQueryOptions({
    queryKey: ['manage', hotelId, 'reviews'],
    queryFn: ({ signal, pageParam }) => readReviews(hotelId, pageParam === null ? {} : { before: pageParam }, signal),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next,
  })

/** The list starts below a given id, so the first one below the next id is the review itself, if it still exists. */
async function readReview(hotelId: number, id: number) {
  const { content } = await readReviews(hotelId, { before: id + 1, size: 1 })
  return content[0]?.id === id ? content[0] : null
}

/** "changed": not saved, as the review is not what it was, or null if the guest has deleted it. */
export type Replied = { kind: 'saved' } | { kind: 'changed'; now: HotelReview | null }

/** Safe to repeat: a reply that arrived although its answer got lost is recognised. */
export async function sendReply(hotelId: number, review: HotelReview, text: string): Promise<Replied> {
  const body = { text: text.trim(), version: review.version }
  try {
    await unwrap(api.PUT('/api/v1/manager/hotels/{hotelId}/reviews/{id}/reply', { params: { path: { hotelId, id: review.id } }, body, signal: timeout() }))
    return { kind: 'saved' }
  } catch (error) {
    if (isAnswer(error) && error.status !== 409 && error.status !== 404) throw error
    const now = await readReview(hotelId, review.id).catch(() => undefined)
    if (now === undefined) throw error
    if (now?.reply === body.text) return { kind: 'saved' }
    if (isAnswer(error)) return { kind: 'changed', now }
    throw error
  }
}

/** Both only say how it should be, so after a lost answer they can simply be sent again. */
export const hideReview = (id: number, reason: string) =>
  unwrap(api.PUT('/api/v1/admin/reviews/{id}/hidden', { params: { path: { id } }, body: { reason: reason.trim() }, signal: timeout() }))
export const showReview = (id: number) => unwrap(api.DELETE('/api/v1/admin/reviews/{id}/hidden', { params: { path: { id } }, signal: timeout() }))
