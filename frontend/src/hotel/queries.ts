import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import type { Day } from '../lib/dates.ts'

export const hotelQuery = (id: number) =>
  queryOptions({
    queryKey: ['hotels', id],
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/hotels/{id}', { params: { path: { id } }, signal })),
    staleTime: 60_000,
  })

/** With a stay, the rooms free on all its nights. Without, every room, including those out of use. */
export const roomsQuery = (hotelId: number, stay: { checkIn: Day; checkOut: Day } | null) =>
  queryOptions({
    queryKey: ['hotels', hotelId, 'rooms', stay],
    queryFn: ({ signal }) =>
      unwrap(api.GET('/api/v1/hotels/{hotelId}/rooms', { params: { path: { hotelId }, query: stay ?? {} }, signal })),
    select: (rooms) => rooms.filter((room) => room.status === 'AVAILABLE').sort((a, b) => a.price - b.price),
    placeholderData: keepPreviousData,
  })
