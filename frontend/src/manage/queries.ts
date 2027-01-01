import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import { ApiFailure } from '../api/failure.ts'
import type { components } from '../api/schema'
import { serverOffset } from '../flash/clock.ts'
import { addDays, serverToday, type Day } from '../lib/dates.ts'
import { MAX_DAYS, type BookingFilter } from './filter.ts'
import { byRoomNumber, type Hotel } from './forms.ts'

type Schemas = components['schemas']
export type Booking = Schemas['HotelReservationResponse']

export const TIMEOUT_MS = 15_000
const timeout = () => AbortSignal.timeout(TIMEOUT_MS)

/** Everything in a list, page after page. Stop early and the rest is not asked for. */
export async function* everyOne<T>(load: (page: number) => Promise<{ content: T[]; last: boolean }>): AsyncGenerator<T> {
  for (let page = 0; ; page++) {
    const { content, last } = await load(page)
    yield* content
    if (last) return
  }
}

export const isMissing = (error: unknown) => error instanceof ApiFailure && error.status === 404

/* All keys of a hotel start with ['manage', its id], so that one call refreshes everything about it. */

export const hotelsQuery = (page: number) =>
  queryOptions({
    queryKey: ['manage', 'hotels', page],
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/manager/hotels', { params: { query: { page, size: 20 } }, signal })),
    placeholderData: keepPreviousData,
  })

export const allHotels = () =>
  everyOne((page) => unwrap(api.GET('/api/v1/manager/hotels', { params: { query: { page, size: 50 } }, signal: timeout() })))

export const readHotel = (id: number, signal = timeout()) => unwrap(api.GET('/api/v1/hotels/{id}', { params: { path: { id } }, signal }))

/**
 * A hotel this account manages, or null if it is closed. Anyone may read an open hotel, and a closed
 * one looks as if it had never been. The list of its sales tells more: it is refused to those who
 * don't manage the hotel, and is still there after the hotel has closed.
 */
export const hotelQuery = (id: number) =>
  queryOptions({
    queryKey: ['manage', id, 'hotel'],
    queryFn: async ({ signal }): Promise<Hotel | null> => {
      const [hotel] = await Promise.all([
        readHotel(id, signal).catch((error: unknown) => {
          if (isMissing(error)) return null
          throw error
        }),
        unwrap(api.GET('/api/v1/manager/hotels/{hotelId}/flash-sales', { params: { path: { hotelId: id }, query: { page: 0, size: 1 } }, signal })),
      ])
      return hotel
    },
  })

/** All of them, whatever their status: the API has no pages here. */
export const readRooms = async (hotelId: number, signal = timeout()) =>
  (await unwrap(api.GET('/api/v1/hotels/{hotelId}/rooms', { params: { path: { hotelId } }, signal }))).sort(byRoomNumber)

export const roomsQuery = (hotelId: number) => queryOptions({ queryKey: ['manage', hotelId, 'rooms'], queryFn: ({ signal }) => readRooms(hotelId, signal) })

/** With the server's clock, as its day decides who may check in and how many nights are left. */
export async function readBookings(hotelId: number, { page, ...query }: BookingFilter, size: number, signal = timeout()) {
  const answer = await api.GET('/api/v1/manager/hotels/{hotelId}/reservations', { params: { path: { hotelId }, query: { ...query, page, size } }, signal })
  const offset = serverOffset(answer.response)
  return { ...(await unwrap(Promise.resolve(answer))), offset }
}

export const bookingsQuery = (hotelId: number, filter: BookingFilter) =>
  queryOptions({
    queryKey: ['manage', hotelId, 'bookings', filter],
    queryFn: ({ signal }) => readBookings(hotelId, filter, 20, signal),
    placeholderData: keepPreviousData,
  })

/** Who has this room from today on, for as far as the API looks ahead. */
export const roomCalendarQuery = (hotelId: number, today = serverToday()) =>
  queryOptions({
    queryKey: ['manage', hotelId, 'calendar', today],
    queryFn: ({ signal }) =>
      unwrap(
        api.GET('/api/v1/manager/hotels/{hotelId}/calendar', { params: { path: { hotelId }, query: { from: today, to: addDays(today, MAX_DAYS) } }, signal }),
      ),
    staleTime: 0,
  })

/** What is still going on in a hotel. Counted by the server, or over all pages: none of these lists fits on one. */
export const ongoingQuery = (hotelId: number, today = serverToday()) =>
  queryOptions({
    queryKey: ['manage', hotelId, 'ongoing', today],
    queryFn: async ({ signal }) => {
      const howMany = async (status: BookingFilter['status'], from: Day, to: Day) =>
        (await readBookings(hotelId, { from, to, status, page: 0 }, 1, signal)).totalElements
      const openSales = async () => {
        let open = 0
        const pages = everyOne((page) =>
          unwrap(api.GET('/api/v1/manager/hotels/{hotelId}/flash-sales', { params: { path: { hotelId }, query: { page, size: 50 } }, signal })),
        )
        for await (const sale of pages) if (Date.parse(sale.endsAt) > Date.now()) open++
        return open
      }
      const yearOn = addDays(today, MAX_DAYS)
      const [inHouse, confirmed, unpaid, sales] = await Promise.all([
        howMany('CHECKED_IN', addDays(today, -MAX_DAYS), today), // also those who should have left
        howMany('CONFIRMED', today, yearOn),
        howMany('PAYMENT_PENDING', today, yearOn),
        openSales(),
      ])
      return { inHouse, confirmed, unpaid, sales }
    },
    staleTime: 0,
  })
