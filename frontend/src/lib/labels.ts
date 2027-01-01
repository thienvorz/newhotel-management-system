import type { components } from '../api/schema'

type Schemas = components['schemas']
type RoomType = Schemas['RoomResponse']['roomType']
type ReservationStatus = Schemas['ReservationResponse']['status']

/** The API has no list of amenities, only their ids. These are the rows of migration V2. */
export const AMENITIES: ReadonlyMap<number, string> = new Map([
  [1, 'Wi-Fi'],
  [2, 'Pool'],
  [3, 'Gym'],
  [4, 'Spa'],
  [5, 'Parking'],
  [6, 'Breakfast'],
  [7, 'Airport shuttle'],
])

export const ROOM_TYPES: Record<RoomType, string> = {
  STANDARD: 'Standard',
  DELUXE: 'Deluxe',
  PREMIUM: 'Premium',
  SUITE: 'Suite',
}

export const ROOM_STATUS: Record<Schemas['RoomResponse']['status'], string> = {
  AVAILABLE: 'Available',
  MAINTENANCE: 'Maintenance',
  OUT_OF_SERVICE: 'Out of service',
}

export const GATEWAYS: Record<Schemas['ReservationRequest']['gateway'], string> = {
  STRIPE: 'Stripe',
  PAYPAL: 'PayPal',
  RAZORPAY: 'Razorpay',
}

export const RESERVATION_STATUS: Record<ReservationStatus, string> = {
  PENDING: 'Processing',
  LOCK_ROOM: 'Holding the room',
  PAYMENT_PENDING: 'Awaiting payment',
  CONFIRMED: 'Confirmed',
  CHECKED_IN: 'Checked in',
  CHECKED_OUT: 'Checked out',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
}
