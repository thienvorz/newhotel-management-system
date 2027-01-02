import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import type { components } from '../api/schema'

type Schemas = components['schemas']
export type Points = Schemas['PointsResponse']
export type Entry = Schemas['PointsEntryResponse']
export type Tier = Points['tier']

export const TIERS: Record<Tier, string> = { MEMBER: 'Member', SILVER: 'Silver', GOLD: 'Gold' }

/** The email keeps one customer's points from ever being shown to the next. */
export const pointsQuery = (email: string) =>
  queryOptions({
    queryKey: ['points', email, 'summary'],
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/me/points', { signal })),
  })

/** Each part goes on from the last entry of the one before, so new entries don't push any into the next part. */
export const historyQuery = (email: string) =>
  infiniteQueryOptions({
    queryKey: ['points', email, 'history'],
    queryFn: ({ signal, pageParam }) => unwrap(api.GET('/api/v1/me/points/history', { params: { query: pageParam === null ? {} : { before: pageParam } }, signal })),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next,
  })

/** After anything that may have changed them: a booking, a cancellation. */
export const refreshPoints = (queryClient: QueryClient, email: string) => queryClient.invalidateQueries({ queryKey: ['points', email] })
