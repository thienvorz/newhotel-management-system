import type { components } from '../api/schema'
import { nightsBetween } from '../lib/dates.ts'
import { stayTotal } from '../lib/money.ts'

type Schemas = components['schemas']

/** With its start and end in page time, see clock.ts. */
export type Sale = Schemas['FlashSaleResponse'] & { opens: number; closes: number }

/** app.flash-sale.lobby of the backend, which the API does not tell. */
export const LOBBY_MS = 10 * 60_000

/** "soon": not even the queue is open. "lobby": the queue is, the sale is not. */
export type Phase = 'soon' | 'lobby' | 'open' | 'over'

export function phaseOf({ opens, closes }: Pick<Sale, 'opens' | 'closes'>, now: number): Phase {
  if (now >= closes) return 'over' // first, as a sale can be ended before it opens
  if (now >= opens) return 'open'
  return now >= opens - LOBBY_MS ? 'lobby' : 'soon'
}

export const totalOf = ({ price, checkIn, checkOut }: Schemas['FlashSaleResponse']) => stayTotal(price, nightsBetween(checkIn, checkOut))

type Trip = Schemas['ReservationResponse']

export const looksLike = (sale: Schemas['FlashSaleResponse'], trip: Trip) =>
  trip.hotelId === sale.hotelId && trip.checkIn === sale.checkIn && trip.checkOut === sale.checkOut && trip.totalAmount === totalOf(sale)

/**
 * A booking doesn't say which sale it is from. But it has the sale's hotel, stay and total, its room
 * is of the kind on sale, and that room usually costs more.
 */
export const isFrom = (sale: Schemas['FlashSaleResponse'], trip: Trip, room: Schemas['RoomResponse'] | undefined) =>
  looksLike(sale, trip) && room?.id === trip.roomId && room.roomType === sale.roomType && room.capacity === sale.capacity && room.price > sale.price
