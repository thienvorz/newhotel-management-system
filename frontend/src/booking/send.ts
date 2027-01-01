import { api, unwrap } from '../api/client.ts'
import { ApiFailure } from '../api/failure.ts'
import type { components } from '../api/schema'
import { nightsBetween } from '../lib/dates.ts'
import { stayTotal } from '../lib/money.ts'
import type { Intent } from './intents.ts'

type Schemas = components['schemas']

/** Why there is no booking: the room is gone, costs something else now, is being booked by someone, or can't be booked like this. */
export type Refusal = 'sold-out' | 'price-changed' | 'busy' | 'invalid'

export type Outcome =
  | { kind: 'booked'; booking: Schemas['ReservationResponse'] }
  | { kind: 'refused'; refusal: Refusal }
  /** The connection or the server failed, so there may or may not be a booking. Only the same key can tell. */
  | { kind: 'unsure' }
  | { kind: 'signed-out' }

const TIMEOUT_MS = 15_000
const WAITS_MS = [300, 1_000, 2_000]
const MAX_TRIES = 8

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const underWay = new Map<string, Promise<Outcome>>()

/**
 * Sends an order until it is clear what became of it, always with the same key. Asking again while
 * it is under way joins the first call.
 *
 * @param sentBefore an earlier attempt may have reached the server, from this page or before a reload
 */
export function sendOrder(intent: Intent, sentBefore: boolean, waits = WAITS_MS): Promise<Outcome> {
  const running = underWay.get(intent.key)
  if (running) return running
  const sending = attempt(intent, sentBefore, waits).finally(() => underWay.delete(intent.key))
  underWay.set(intent.key, sending)
  return sending
}

async function attempt(intent: Intent, sentBefore: boolean, waits: number[]): Promise<Outcome> {
  let unsure = sentBefore
  let conflicts = 0
  let reason: Refusal | undefined
  for (let tries = 0; ; tries++) {
    try {
      return { kind: 'booked', booking: await post(intent) }
    } catch (error) {
      if (!isAnswer(error)) {
        unsure = true
        conflicts = 0
        if (tries >= waits.length) return { kind: 'unsure' }
      } else if (error.status === 401) {
        return { kind: 'signed-out' }
      } else if (error.status === 409) {
        // The room may be held by this very order: an attempt whose answer got lost, or one from
        // another tab. The server looks for the key first, so once the room is known to be taken,
        // asking again gives the booking if it is ours. Hence one conflict never counts as a no.
        conflicts++
        const before = reason
        reason = await whyRefused(intent)
        if (tries >= MAX_TRIES) return { kind: 'unsure' }
        if (reason === before && conflicts > (unsure ? 2 : 1)) {
          // Still held, and maybe by our own attempt, which could yet succeed.
          return unsure && reason === 'busy' ? { kind: 'unsure' } : { kind: 'refused', refusal: reason }
        }
      } else {
        return { kind: 'refused', refusal: error.status === 404 ? 'sold-out' : 'invalid' }
      }
    }
    await pause(waits[Math.min(tries, waits.length - 1)] ?? 0)
  }
}

/** Without an answer, or with one that says nothing about the order, it may have been carried out. */
export const isAnswer = (error: unknown): error is ApiFailure =>
  error instanceof ApiFailure && error.status < 500 && error.status !== 408 && error.status !== 429

function post({ key, roomId, checkIn, checkOut, guests, gateway, expectedTotal }: Intent) {
  return unwrap(
    api.POST('/api/v1/reservations', {
      params: { header: { 'Idempotency-Key': key } },
      body: { roomId, checkIn, checkOut, guests, gateway, expectedTotal },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }),
  )
}

/** A 409 carries no code, and its message is not meant to be parsed. The list of free rooms tells. */
async function whyRefused({ hotelId, roomId, checkIn, checkOut, expectedTotal }: Intent): Promise<Refusal> {
  try {
    const rooms = await unwrap(
      api.GET('/api/v1/hotels/{hotelId}/rooms', {
        params: { path: { hotelId }, query: { checkIn, checkOut } },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }),
    )
    const room = rooms.find(({ id }) => id === roomId)
    if (!room) return 'sold-out'
    return stayTotal(room.price, nightsBetween(checkIn, checkOut)) === expectedTotal ? 'busy' : 'price-changed'
  } catch (error) {
    return error instanceof ApiFailure && error.status === 404 ? 'sold-out' : 'busy' // 404: the hotel has closed
  }
}
