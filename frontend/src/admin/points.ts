import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import { isAnswer } from '../api/failure.ts'
import type { components } from '../api/schema'

export type AdminEntry = components['schemas']['PointsEntryForAdmin']

/** The backend's limit for one adjustment. */
export const MAX_ADJUSTMENT = 100_000
export const MAX_REASON = 500
const TIMEOUT_MS = 15_000

export const customerQuery = (email: string) =>
  queryOptions({
    queryKey: ['manage', 'points', email],
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/admin/points', { params: { query: { email } }, signal })),
  })

export const customerHistoryQuery = (email: string, customerId: number) =>
  infiniteQueryOptions({
    queryKey: ['manage', 'points', email, customerId, 'history'],
    queryFn: ({ signal, pageParam }) =>
      unwrap(api.GET('/api/v1/admin/points/{customerId}/history', { params: { path: { customerId }, query: pageParam === null ? {} : { before: pageParam } }, signal })),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next,
  })

export interface Adjustment {
  /** The Idempotency-Key. However often the adjustment is sent with it, it counts once. */
  key: string
  /** Negative to take points away. */
  points: number
  reason: string
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Sends it until there is an answer, a few times at most. If this throws without one, send the same again, never a new one. */
export async function adjust(customerId: number, { key, points, reason }: Adjustment, waits = [500, 2_000]) {
  for (let tries = 0; ; tries++) {
    try {
      return await unwrap(
        api.POST('/api/v1/admin/points/{customerId}/adjustments', {
          params: { path: { customerId }, header: { 'Idempotency-Key': key } },
          body: { points, reason },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }),
      )
    } catch (error) {
      const wait = waits[tries]
      if (isAnswer(error) || wait === undefined) throw error
      await pause(wait)
    }
  }
}
