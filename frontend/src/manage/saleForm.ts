import type { components } from '../api/schema'
import type { Day } from '../lib/dates.ts'
import { formatMoney } from '../lib/money.ts'
import { priceOf, type Errors, type Room } from './forms.ts'
import { formatMoment, readLocal } from './localTime.ts'

export interface SaleForm {
  name: string
  stay: { checkIn: Day; checkOut: Day } | null
  /** Rooms of one kind, see kindOf. */
  rooms: readonly Room[]
  /** Per night. */
  price: string
  /** As typed, in the time of this device. */
  startsAt: string
  endsAt: string
}
export const EMPTY_SALE: SaleForm = { name: '', stay: null, rooms: [], price: '', startsAt: '', endsAt: '' }
/** FlashSaleRequest.java */
export const MAX_ROOMS = 500

/** Customers can't choose their room in a sale, so all must be of one type and capacity. */
export const kindOf = (room: Room) => `${room.roomType} ${room.capacity}`

export function byKind(rooms: readonly Room[]): Map<string, Room[]> {
  const kinds = new Map<string, Room[]>()
  for (const room of rooms) kinds.set(kindOf(room), [...(kinds.get(kindOf(room)) ?? []), room])
  return kinds
}

/** The moment the check-in day begins for the backend, which counts in UTC. The sale must be over by then. */
export const mustEndBefore = (checkIn: Day) => Date.parse(`${checkIn}T00:00:00Z`)

/** The same rules as FlashSaleService.create, so that the server should have nothing left to refuse but what has just changed. */
export function saleErrors(form: SaleForm, now: number, offsetAt?: (ms: number) => number): Errors<SaleForm> {
  const errors: Errors<SaleForm> = {}
  if (!form.name.trim()) errors.name = 'Give the sale a name. Customers will see it.'
  if (!form.stay) errors.stay = 'Choose the nights to sell.'
  if (form.rooms.length === 0) errors.rooms = 'Choose at least one room.'
  else if (form.rooms.length > MAX_ROOMS) errors.rooms = `Choose at most ${MAX_ROOMS} rooms.`
  else if (new Set(form.rooms.map(kindOf)).size > 1) errors.rooms = 'All rooms must be of the same type and sleep the same number of guests.'

  const price = priceOf(form.price)
  const cheapest = form.rooms.toSorted((a, b) => a.price - b.price)[0]
  if (price === null) errors.price = 'Enter a price such as 59 or 59.50.'
  else if (cheapest && price >= cheapest.price) errors.price = `Must be below ${formatMoney(cheapest.price)}, the usual price of room ${cheapest.roomNumber}.`

  const skipped = 'The clocks go forward over this time, so it does not exist. Choose another.'
  const starts = readLocal(form.startsAt, offsetAt)
  const ends = readLocal(form.endsAt, offsetAt)
  if (starts.kind === 'skipped') errors.startsAt = skipped
  else if (starts.kind === 'empty') errors.startsAt = 'Choose when the sale opens.'
  else if (starts.ms <= now) errors.startsAt = 'This is in the past.'
  if (ends.kind === 'skipped') errors.endsAt = skipped
  else if (ends.kind === 'empty') errors.endsAt = 'Choose when the sale ends.'
  else if ('ms' in starts && ends.ms <= starts.ms) errors.endsAt = 'The sale must end after it opens.'
  else if (form.stay && ends.ms >= mustEndBefore(form.stay.checkIn)) errors.endsAt = `Must be before ${formatMoment(mustEndBefore(form.stay.checkIn))}, when the check-in day begins in UTC.`
  return errors
}

/** Only for a form without errors. */
export function saleRequest(form: SaleForm): components['schemas']['FlashSaleRequest'] {
  const starts = readLocal(form.startsAt)
  const ends = readLocal(form.endsAt)
  const price = priceOf(form.price)
  if (!form.stay || price === null || !('ms' in starts) || !('ms' in ends)) throw new Error('The form has errors')
  return {
    name: form.name.trim(),
    ...form.stay,
    roomIds: form.rooms.map(({ id }) => id),
    price,
    startsAt: new Date(starts.ms).toISOString(),
    endsAt: new Date(ends.ms).toISOString(),
  }
}
