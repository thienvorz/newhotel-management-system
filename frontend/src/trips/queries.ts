import { queryOptions } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import type { components } from '../api/schema'
import { serverToday } from '../lib/dates.ts'
import { count } from '../lib/text.ts'

export type Trip = components['schemas']['ReservationResponse']

/** What a cancellation does with the points. Empty if none were used. */
export const pointsReturned = ({ pointsUsed }: Trip) => (pointsUsed > 0 ? ` You get your ${count(pointsUsed, 'point')} back as well.` : '')

/** The email keeps one customer's bookings from ever being shown to the next. */
export const tripsQuery = (email: string) =>
  queryOptions({
    queryKey: ['trips', email],
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/reservations/me', { signal })),
    select: (trips) => trips.toSorted((a, b) => b.id - a.id),
  })

const QUICK_MS = 1_000
const SLOW_MS = 5_000

/** Asks again until the payment is settled: often at first, as it usually takes a second. Pauses while the tab is hidden. */
export const tripQuery = (email: string, id: number) =>
  queryOptions({
    queryKey: ['trips', email, id],
    queryFn: ({ signal }) => unwrap(api.GET('/api/v1/reservations/{id}', { params: { path: { id } }, signal })),
    refetchInterval: ({ state }) => state.data?.status === 'PAYMENT_PENDING' && (state.dataUpdateCount < 15 ? QUICK_MS : SLOW_MS),
  })

/** The backend's rules: an unpaid booking at any time, a paid one until the day before check-in. */
export const canCancel = ({ status, checkIn }: Trip, now = new Date()): boolean =>
  status === 'PAYMENT_PENDING' || (status === 'CONFIRMED' && checkIn > serverToday(now))

/** Confirming a booking clears its payment deadline. One that was cancelled with the deadline still set was never paid. */
export const wasNeverPaid = ({ status, expiresAt }: Trip): boolean => status === 'CANCELLED' && expiresAt !== null
