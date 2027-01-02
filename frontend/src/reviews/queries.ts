import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import type { components } from '../api/schema'

type Schemas = components['schemas']
export type Rating = Schemas['HotelRatingResponse']
export type Review = Schemas['ReviewResponse']

/** The longest text the backend takes, both for reviews and replies. */
export const MAX_TEXT = 2000

export const ratingQuery = (hotelId: number) =>
  queryOptions({
    queryKey: ['hotels', hotelId, 'rating'],
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/hotels/{hotelId}/rating', { params: { path: { hotelId } }, signal })),
  })

/** Each part goes on from the last review of the one before, so new reviews don't push any into the next part. */
export const reviewsQuery = (hotelId: number) =>
  infiniteQueryOptions({
    queryKey: ['hotels', hotelId, 'reviews'],
    queryFn: ({ signal, pageParam }) =>
      unwrap(api.GET('/api/v1/hotels/{hotelId}/reviews', { params: { path: { hotelId }, query: pageParam === null ? {} : { before: pageParam } }, signal })),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next,
  })

/** What guests see of a hotel's reviews. The search keeps its results for up to a minute on the server as well. */
export const refreshReviews = (queryClient: QueryClient, hotelId: number) =>
  Promise.all(
    [['hotels', hotelId, 'rating'], ['hotels', hotelId, 'reviews'], ['hotels', 'search']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  )

const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' })
export const formatDate = (moment: string) => date.format(Date.parse(moment))
