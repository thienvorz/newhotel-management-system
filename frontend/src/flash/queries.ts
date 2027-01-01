import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import type { components } from '../api/schema'
import { pageTime } from './clock.ts'
import { isFrom, type Sale } from './sale.ts'

type Schemas = components['schemas']

/** Adds its start and end in page time. */
export const timed = (sale: Schemas['FlashSaleResponse'], toPageTime: (moment: string) => number): Sale => ({
  ...sale,
  opens: toPageTime(sale.startsAt),
  closes: toPageTime(sale.endsAt),
})

/** Open and upcoming sales, by start. */
export const salesQuery = (page: number) =>
  queryOptions({
    queryKey: ['flash-sales', 'list', page],
    queryFn: async ({ signal }) => {
      const answer = await api.GET('/api/v1/flash-sales', { params: { query: { page, size: 20 } }, signal })
      const toPageTime = pageTime(answer.response)
      const { content, totalPages } = await unwrap(Promise.resolve(answer))
      return { totalPages, sales: content.map((sale) => timed(sale, toPageTime)) }
    },
    placeholderData: keepPreviousData,
  })

/** The open or upcoming sale a booking is from, or null. Goes through all pages, as the API can't be asked for it. */
export const saleOfQuery = (trip: Schemas['ReservationResponse'], room: Schemas['RoomResponse'] | undefined) =>
  queryOptions({
    queryKey: ['flash-sales', 'of', trip.id],
    queryFn: async ({ signal }) => {
      for (let page = 0; ; page++) {
        const { content, last } = await unwrap(api.GET('/api/v1/flash-sales', { params: { query: { page, size: 50 } }, signal }))
        const sale = content.find((candidate) => isFrom(candidate, trip, room))
        if (sale || last) return sale ?? null
      }
    },
  })

export const saleQuery = (id: number) =>
  queryOptions({
    queryKey: ['flash-sales', id],
    queryFn: async ({ signal }) => {
      const answer = await api.GET('/api/v1/flash-sales/{id}', { params: { path: { id } }, signal })
      const toPageTime = pageTime(answer.response)
      return timed(await unwrap(Promise.resolve(answer)), toPageTime)
    },
  })
