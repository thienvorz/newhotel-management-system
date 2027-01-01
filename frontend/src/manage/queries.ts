import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import { ApiFailure } from '../api/failure.ts'
import type { components } from '../api/schema'
import { pageTime, serverOffset } from '../flash/clock.ts'
import { timed } from '../flash/queries.ts'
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
        unwrap(readSales(id, 0, 1, signal)),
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

export const calendarQuery = (hotelId: number, from: Day, to: Day) =>
  queryOptions({
    queryKey: ['manage', hotelId, 'calendar', from, to],
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/manager/hotels/{hotelId}/calendar', { params: { path: { hotelId }, query: { from, to } }, signal })),
  })

/** Who has the rooms from today on, for as far as the API looks ahead. */
export const aheadQuery = (hotelId: number, today = serverToday()) => calendarQuery(hotelId, today, addDays(today, MAX_DAYS))

/** Newest first, in pages. */
export const readSales = (hotelId: number, page: number, size: number, signal = timeout()) =>
  api.GET('/api/v1/manager/hotels/{hotelId}/flash-sales', { params: { path: { hotelId }, query: { page, size } }, signal })

export const allSales = (hotelId: number, signal?: AbortSignal) => everyOne((page) => unwrap(readSales(hotelId, page, 50, signal)))

export const salesQuery = (hotelId: number, page: number) =>
  queryOptions({
    queryKey: ['manage', hotelId, 'sales', page],
    queryFn: async ({ signal }) => {
      const answer = await readSales(hotelId, page, 20, signal)
      const toPageTime = pageTime(answer.response)
      const { content, totalPages, totalElements } = await unwrap(Promise.resolve(answer))
      return { totalPages, totalElements, sales: content.map((sale) => timed(sale, toPageTime)) }
    },
    placeholderData: keepPreviousData,
  })

/** The rooms that can go on sale for these nights: in use and free on all of them. With the server's clock. */
export async function readFreeRooms(hotelId: number, { checkIn, checkOut }: { checkIn: Day; checkOut: Day }, signal = timeout()) {
  const answer = await api.GET('/api/v1/hotels/{hotelId}/rooms', { params: { path: { hotelId }, query: { checkIn, checkOut } }, signal })
  const offset = serverOffset(answer.response)
  return { rooms: (await unwrap(Promise.resolve(answer))).sort(byRoomNumber), offset }
}

/** What is still going on in a hotel. Counted by the server, or over all pages: none of these lists fits on one. */
export const ongoingQuery = (hotelId: number, today = serverToday()) =>
  queryOptions({
    queryKey: ['manage', hotelId, 'ongoing', today],
    queryFn: async ({ signal }) => {
      const howMany = async (status: BookingFilter['status'], from: Day, to: Day) =>
        (await readBookings(hotelId, { from, to, status, page: 0 }, 1, signal)).totalElements
      const openSales = async () => {
        let open = 0
        for await (const sale of allSales(hotelId, signal)) if (Date.parse(sale.endsAt) > Date.now()) open++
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
