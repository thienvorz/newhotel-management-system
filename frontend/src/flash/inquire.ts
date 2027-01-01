import type { QueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../api/client.ts'
import { ApiFailure } from '../api/failure.ts'
import { roomsQuery } from '../hotel/queries.ts'
import { buy, myTrips } from './buy.ts'
import { readEntry, updateEntry, type Entry } from './entry.ts'
import { saleQuery } from './queries.ts'
import type { Event } from './queue.ts'
import { isFrom, looksLike, type Sale } from './sale.ts'

/** Short, so that a request that hangs leaves time for another before the server gives the place away. */
const TIMEOUT_MS = 10_000
/** Redis, which ends the queue, and the clock we compare with may differ a little. */
const CLOSE_TO_THE_END_MS = 2_000

const silent = (): Event => ({ type: 'silent', now: performance.now(), jitter: Math.random() })
const isGone = (error: unknown) => error instanceof ApiFailure && error.status === 404

/**
 * Finds out where the customer stands: what to settle first, or what has become of the ticket. Used
 * after loading the page, for every poll, and when the tab is looked at again. Never joins the queue
 * by itself: whoever has lost their place would end up at the back without knowing.
 */
export async function inquire(client: QueryClient, email: string, sale: Sale, emit: (event: Event) => void): Promise<Event> {
  try {
    const entry = await readEntry(email, sale.id)
    if (entry?.attempt) {
      emit({ type: 'resume' })
      return await buy(email, sale)
    }
    if (entry?.bookingId) return await revisit(entry.bookingId)
    if (!entry?.ticket) return { type: 'nothing' }
    const { ticket } = entry
    try {
      const status = await unwrap(
        api.GET('/api/v1/flash-sales/{id}/queue/{ticket}', { params: { path: { id: sale.id, ticket } }, signal: AbortSignal.timeout(TIMEOUT_MS) }),
      )
      const now = performance.now()
      if (status.state === 'ADMITTED' && !entry.admitted) {
        await updateEntry(email, sale.id, (old) => (old.ticket === ticket ? { ...old, admitted: true } : old))
      }
      return { type: 'status', status, now }
    } catch (error) {
      if (!isGone(error)) throw error
    }
    // Another tab may just have bought with this ticket, or got a new one.
    const latest = await readEntry(email, sale.id)
    if (latest?.ticket !== ticket || latest.attempt) return await inquire(client, email, sale, emit)
    return await whyGone(client, email, sale, latest)
  } catch {
    return silent()
  }
}

async function revisit(bookingId: number): Promise<Event> {
  const { status } = await unwrap(api.GET('/api/v1/reservations/{id}', { params: { path: { id: bookingId } }, signal: AbortSignal.timeout(TIMEOUT_MS) }))
  return status === 'CANCELLED' ? { type: 'gone', why: 'unpaid' } : { type: 'booked', bookingId, justNow: false }
}

/** A 404 for the ticket can mean four things: bought on another device, sale over, turn over, or not there when the turn came. */
async function whyGone(client: QueryClient, email: string, sale: Sale, entry: Entry): Promise<Event> {
  const bookingId = await findPurchase(client, email, sale)
  if (bookingId) return { type: 'booked', bookingId, justNow: false }
  if (await isOver(client, sale.id)) return { type: 'gone', why: 'over' }
  return { type: 'gone', why: entry.admitted ? 'turn-passed' : 'place-lost' }
}

async function isOver(client: QueryClient, saleId: number): Promise<boolean> {
  try {
    const { closes } = await client.fetchQuery({ ...saleQuery(saleId), retry: false })
    return closes - performance.now() < CLOSE_TO_THE_END_MS
  } catch (error) {
    if (isGone(error)) return true // the hotel has closed
    throw error
  }
}

/** The customer's room from this sale, if they have one, wherever they bought it. */
async function findPurchase(client: QueryClient, email: string, sale: Sale): Promise<number | null> {
  const trips = (await myTrips()).filter((trip) => trip.status !== 'CANCELLED' && looksLike(sale, trip))
  if (trips.length === 0) return null
  const rooms = await client.fetchQuery({ ...roomsQuery(sale.hotelId, null), retry: false })
  const trip = trips.find((candidate) => isFrom(sale, candidate, rooms.find(({ id }) => id === candidate.roomId)))
  if (!trip) return null
  await updateEntry(email, sale.id, () => ({ bookingId: trip.id }))
  return trip.id
}

/** Joins the queue, or returns to the place the customer still has there. */
export async function join(client: QueryClient, email: string, sale: Sale): Promise<Event> {
  try {
    const status = await unwrap(api.POST('/api/v1/flash-sales/{id}/queue', { params: { path: { id: sale.id } }, signal: AbortSignal.timeout(TIMEOUT_MS) }))
    const now = performance.now()
    await updateEntry(email, sale.id, ({ ticket, admitted, attempt }) => ({
      ticket: status.ticket,
      admitted: status.state === 'ADMITTED' || (ticket === status.ticket && admitted === true),
      ...(attempt && { attempt }),
    }))
    return { type: 'status', status, now }
  } catch (error) {
    if (!(error instanceof ApiFailure) || (error.status !== 409 && error.status !== 404)) return { type: 'not-joined' }
    // No code says why: a room from this sale already, too late, or too early, which the page shows once the sale is loaded again.
    try {
      const bookingId = await findPurchase(client, email, sale)
      if (bookingId) return { type: 'booked', bookingId, justNow: false }
      if (await isOver(client, sale.id)) return { type: 'gone', why: 'over' }
    } catch {
      // not known, so just not joined
    }
    return { type: 'not-joined' }
  }
}
