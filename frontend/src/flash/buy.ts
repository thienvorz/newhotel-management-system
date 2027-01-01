import { api, unwrap } from '../api/client.ts'
import type { components } from '../api/schema'
import type { Gateway } from '../booking/intents.ts'
import { isAnswer } from '../booking/send.ts'
import { updateEntry, type Attempt } from './entry.ts'
import type { Event } from './queue.ts'
import { looksLike, type Sale } from './sale.ts'

type Trip = components['schemas']['ReservationResponse']

export interface Order {
  guests: number
  gateway: Gateway
}

const TIMEOUT_MS = 15_000
/** A turn lasts two minutes. An older order is not sent again: if it is the customer's turn once more, they decide anew. */
const RESEND_MS = 2 * 60_000
/** How long an attempt whose answer was lost may still be at work on the server after it refused the next one. */
const LATE_MS = [1_000, 2_000, 3_000]

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const underWay = new Map<string, Promise<Event>>()

/**
 * Buys a room, or finds out what became of an order sent earlier. Calls during another join it.
 *
 * The purchase takes no Idempotency-Key. Sent again, it returns the customer's booking, but only
 * while that is alive: if its payment was declined meanwhile, the server says that it is not the
 * customer's turn, as if nothing had ever been bought. So before and after sending an order again,
 * we look for its result among the customer's bookings.
 */
export function buy(email: string, sale: Sale, order?: Order, late = LATE_MS): Promise<Event> {
  const key = `${sale.id} ${email}`
  const running = underWay.get(key)
  if (running) return running
  const buying = place(email, sale, order, late).finally(() => underWay.delete(key))
  underWay.set(key, buying)
  return buying
}

async function place(email: string, sale: Sale, order: Order | undefined, late: number[]): Promise<Event> {
  let mine: Attempt | undefined
  if (order) {
    try {
      const after = Math.max(0, ...(await myTrips()).map(({ id }) => id))
      mine = { ...order, after, createdAt: Date.now() }
    } catch {
      return { type: 'not-sent', now: performance.now() }
    }
  }
  // Another tab may have been faster: then its order is the one to settle.
  const entry = await updateEntry(email, sale.id, (old) => (mine && !old.attempt && !old.bookingId ? { ...old, attempt: mine } : old))
  if (entry.bookingId) return { type: 'booked', bookingId: entry.bookingId, justNow: true }
  const { attempt } = entry
  if (!attempt) return { type: 'refused', now: performance.now() } // settled by another tab

  try {
    const booking = await settle(sale, attempt, attempt !== mine, late)
    if (booking) {
      await updateEntry(email, sale.id, () => ({ bookingId: booking.id }))
      return { type: 'booked', bookingId: booking.id, justNow: true }
    }
    await updateEntry(email, sale.id, ({ attempt: saved, ...rest }) => (saved && saved.createdAt !== attempt.createdAt ? { ...rest, attempt: saved } : rest))
    return { type: 'refused', now: performance.now() }
  } catch {
    return { type: 'silent', now: performance.now(), jitter: Math.random() } // the order stays saved, to be settled later
  }
}

/** The booking, or null if it is certain that there is none. Throws if that can't be told yet. */
async function settle(sale: Sale, attempt: Attempt, sentBefore: boolean, late: number[]): Promise<Trip | null> {
  const find = async () => (await myTrips()).find((trip) => trip.id > attempt.after && looksLike(sale, trip))

  const earlier = sentBefore && (await find())
  if (earlier) return earlier
  if (Date.now() - attempt.createdAt < RESEND_MS) {
    try {
      return await unwrap(
        api.POST('/api/v1/flash-sales/{id}/reservations', {
          params: { path: { id: sale.id } },
          body: { guests: attempt.guests, gateway: attempt.gateway },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }),
      )
    } catch (error) {
      if (!isAnswer(error) || error.status === 401) throw error
    }
  }
  if (!sentBefore) return null
  for (const ms of late) {
    const found = await find()
    if (found) return found
    await pause(ms)
  }
  return (await find()) ?? null
}

export const myTrips = () => unwrap(api.GET('/api/v1/reservations/me', { signal: AbortSignal.timeout(TIMEOUT_MS) }))
