import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import type { Criteria } from './criteria.ts'

export const PAGE_SIZE = 12

export const searchQuery = ({ page, sort, ...body }: Criteria) =>
  queryOptions({
    queryKey: ['hotels', 'search', body, sort, page],
    // Using the signal makes TanStack Query abort the request once nobody needs its result.
    queryFn: ({ signal }) =>
      unwrap(api.POST('/api/v1/hotels/search', { params: { query: { page, size: PAGE_SIZE, sort } }, body, signal })),
    staleTime: 20_000, // the backend caches results as long
    placeholderData: keepPreviousData,
  })

/** The API can't list cities, so suggest those of the best hotels. */
export const citiesQuery = queryOptions({
  queryKey: ['cities'],
  queryFn: async ({ signal }) => {
    const query = { page: 0, size: 50, sort: 'starRating,desc' }
    const { content } = await unwrap(api.POST('/api/v1/hotels/search', { params: { query }, body: {}, signal }))
    return [...new Set(content.map((hotel) => hotel.city))]
  },
  staleTime: 10 * 60_000,
})
