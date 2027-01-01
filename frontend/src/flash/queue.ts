import type { components } from '../api/schema'

type QueueStatus = components['schemas']['QueueStatus']

/** Why the customer is not in the queue (anymore). */
export type Loss = 'place-lost' | 'turn-passed' | 'unpaid'

/** Where the customer stands. Moments are in page time, see clock.ts. */
export type Place =
  | { at: 'loading' }
  | { at: 'outside'; loss?: Loss }
  | { at: 'joining' }
  | { at: 'lobby'; opensAt: number }
  | { at: 'waiting'; ahead: number; roomsLeft: number | null }
  | { at: 'admitted'; turnEndsAt: number; roomsLeft: number | null }
  /** An order was sent, or is about to be, and its outcome is not known yet. */
  | { at: 'buying'; turnEndsAt: number | null }
  | { at: 'bought'; bookingId: number; justNow: boolean }
  | { at: 'over' }

export interface State {
  place: Place
  /** When to ask the server next; null while there is nothing to ask. */
  askAt: number | null
  /** How many times in a row the server could not be reached. */
  failures: number
  /** What went wrong with the last click: not in the queue, no room, or nothing was even sent. */
  problem?: 'not-joined' | 'refused' | 'not-sent'
}

export type Event =
  /** There is no trace of this customer in this sale on this device. */
  | { type: 'nothing' }
  | { type: 'join' }
  | { type: 'not-joined' }
  | { type: 'status'; status: QueueStatus; now: number }
  /** The server doesn't know the ticket anymore, or the booking was cancelled. */
  | { type: 'gone'; why: Loss | 'over' }
  | { type: 'buy' }
  /** An order from before a reload, or from another tab, is being settled. */
  | { type: 'resume' }
  | { type: 'booked'; bookingId: number; justNow: boolean }
  /** Certain: there is no booking. Whether it is still the customer's turn is for the server to say. */
  | { type: 'refused'; now: number }
  | { type: 'not-sent'; now: number }
  | { type: 'silent'; now: number; jitter: number }

export const START: State = { place: { at: 'loading' }, askAt: 0, failures: 0 }

/** The server forgets those it has not heard from for 45 seconds, so the pauses have to stay far below that. */
const MAX_PAUSE_S = 8

/** What becomes of the customer's place. Pure: the clock, chance and the network come in with the events. */
export function step(state: State, event: Event): State {
  const { place } = state
  const busy = place.at === 'buying' || place.at === 'joining'
  switch (event.type) {
    case 'nothing':
      return place.at === 'loading' ? { place: { at: 'outside' }, askAt: null, failures: 0 } : { ...state, askAt: null, failures: 0 }
    case 'join':
      return { place: { at: 'joining' }, askAt: null, failures: 0 }
    case 'not-joined':
      return { place: { at: 'outside' }, askAt: null, failures: 0, problem: 'not-joined' }
    case 'status':
      // Once an order is sent, only its outcome counts: buying itself ends the turn.
      return place.at === 'buying' ? state : follow(state, event.status, event.now)
    case 'gone':
      if (busy && event.why !== 'over') return state
      return { place: event.why === 'over' ? { at: 'over' } : { at: 'outside', loss: event.why }, askAt: null, failures: 0 }
    case 'buy':
      // A second click finds the order on its way.
      return place.at === 'admitted' ? { place: { at: 'buying', turnEndsAt: place.turnEndsAt }, askAt: null, failures: 0 } : state
    case 'resume':
      return place.at === 'buying' ? state : { ...state, place: { at: 'buying', turnEndsAt: null } }
    case 'booked':
      return { place: { at: 'bought', bookingId: event.bookingId, justNow: event.justNow }, askAt: null, failures: 0 }
    case 'refused':
    case 'not-sent': {
      const turnEndsAt = place.at === 'buying' ? place.turnEndsAt : null
      return {
        place: turnEndsAt === null ? { at: 'loading' } : { at: 'admitted', turnEndsAt, roomsLeft: null },
        askAt: event.now,
        failures: 0,
        problem: event.type,
      }
    }
    case 'silent': {
      // No answer is not a no: the place is kept, and the server asked again.
      const failures = state.failures + 1
      const pause = Math.min(2 ** (failures - 1), MAX_PAUSE_S) * 1000
      return { ...state, failures, askAt: event.now + pause * (0.5 + event.jitter / 2) }
    }
  }
}

function follow({ place, problem }: State, status: QueueStatus, now: number): State {
  const ends = now + (status.secondsLeft ?? 0) * 1000
  const askAt = now + status.pollAfterSeconds * 1000
  const roomsLeft = status.roomsLeft ?? null
  switch (status.state) {
    case 'LOBBY':
      // Seconds are rounded up, so of several answers the earliest moment is the most exact.
      return { place: { at: 'lobby', opensAt: place.at === 'lobby' ? Math.min(place.opensAt, ends) : ends }, askAt, failures: 0 }
    case 'WAITING':
      return { place: { at: 'waiting', ahead: status.ahead ?? 0, roomsLeft }, askAt, failures: 0 }
    case 'ADMITTED': {
      const turnEndsAt = place.at === 'admitted' ? Math.min(place.turnEndsAt, ends) : ends
      return {
        place: { at: 'admitted', turnEndsAt, roomsLeft },
        askAt: Math.max(Math.min(askAt, turnEndsAt), now + 500),
        failures: 0,
        ...(problem && problem !== 'not-joined' && { problem }),
      }
    }
  }
}
