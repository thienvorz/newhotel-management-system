import { api, unwrap } from '../api/client.ts'
import { isAnswer } from '../api/failure.ts'
import { now } from '../flash/clock.ts'
import { nightsBetween, serverToday, type Day } from '../lib/dates.ts'
import type { Status } from './filter.ts'
import { everyOne, readBookings, TIMEOUT_MS, type Booking } from './queries.ts'

export type Action = 'check-in' | 'check-out'
type Stay = Pick<Booking, 'status' | 'checkIn' | 'checkOut'>

/**
 * What can be done with a booking. The server counts days in UTC: east of it, guests can arrive
 * ("waiting") while their day has not begun there.
 */
export function deskState({ status, checkIn, checkOut }: Stay, today: Day, todayHere: Day): Action | 'waiting' | 'missed' | null {
  if (status === 'CHECKED_IN') return 'check-out'
  if (status !== 'CONFIRMED') return null
  if (checkOut <= today) return 'missed'
  if (checkIn <= today) return 'check-in'
  return checkIn <= todayHere ? 'waiting' : null
}

/** How many nights a guest who leaves now gives up, tonight included. */
export const nightsLeft = ({ checkOut }: Stay, today: Day) => Math.max(0, nightsBetween(today, checkOut))

export type DeskResult =
  | { kind: 'done' }
  /** Someone else was faster, and did something else. */
  | { kind: 'changed'; status: Status }
  | { kind: 'not-today' }
  /** The guest before is still checked in to the room. */
  | { kind: 'occupied' }
  | { kind: 'unsure' }

const LATE_MS = [1_000, 3_000]
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Checks a guest in or out. Sent twice, the server refuses the second time, as it also does for
 * other reasons, without saying which. So after a refusal, or when no answer came, the booking
 * itself tells what happened.
 */
export async function act(hotelId: number, booking: Booking, action: Action, late = LATE_MS): Promise<DeskResult> {
  const params = { path: { hotelId, id: booking.id } }
  const options = { params, signal: AbortSignal.timeout(TIMEOUT_MS) }
  try {
    await unwrap(
      action === 'check-in'
        ? api.POST('/api/v1/manager/hotels/{hotelId}/reservations/{id}/check-in', options)
        : api.POST('/api/v1/manager/hotels/{hotelId}/reservations/{id}/check-out', options),
    )
    return { kind: 'done' }
  } catch (error) {
    const refused = isAnswer(error)
    if (refused && error.status !== 409) throw error
    for (const wait of refused ? [0] : late) {
      await pause(wait) // without an answer, it may still be under way
      const found = await find(hotelId, booking).catch(() => null)
      if (!found) continue
      const { status, today } = found
      if (status === (action === 'check-in' ? 'CHECKED_IN' : 'CHECKED_OUT')) return { kind: 'done' }
      if (status !== booking.status) return { kind: 'changed', status }
      if (refused && action === 'check-in') {
        return { kind: deskState({ ...booking, status }, today, today) === 'check-in' ? 'occupied' : 'not-today' }
      }
    }
    return { kind: 'unsure' }
  }
}

/** The API can't be asked for one booking, so this looks through all that touch its first day. */
async function find(hotelId: number, { id, checkIn }: Booking) {
  let today = ''
  const sameDay = everyOne(async (page) => {
    const answer = await readBookings(hotelId, { from: checkIn, to: checkIn, status: undefined, page }, 100)
    today = serverToday(new Date(now() + answer.offset))
    return answer
  })
  for await (const booking of sameDay) if (booking.id === id) return { status: booking.status, today }
  return null
}
