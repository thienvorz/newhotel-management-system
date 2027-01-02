import type { components } from '../api/schema'
import { phoneProblem } from '../lib/phone.ts'

type Schemas = components['schemas']
export type Hotel = Schemas['HotelResponse']
export type Room = Schemas['RoomResponse']

/** As typed: numbers are text until they are sent. */
export interface HotelForm {
  name: string
  city: string
  address: string
  description: string
  starRating: string
  phone: string
  checkInTime: string
  checkOutTime: string
  houseRules: string
  amenityIds: readonly number[]
}
export interface RoomForm {
  roomNumber: string
  roomType: Room['roomType']
  capacity: string
  price: string
  features: string
}
export type Errors<T> = { [K in keyof T]?: string }

export const EMPTY_HOTEL: HotelForm = {
  name: '',
  city: '',
  address: '',
  description: '',
  starRating: '3',
  phone: '',
  checkInTime: '',
  checkOutTime: '',
  houseRules: '',
  amenityIds: [],
}
export const EMPTY_ROOM: RoomForm = { roomNumber: '', roomType: 'STANDARD', capacity: '2', price: '', features: '' }

const byNumber = (ids: readonly number[]) => ids.toSorted((a, b) => a - b)

export const hotelForm = (hotel: Hotel): HotelForm => ({
  name: hotel.name,
  city: hotel.city,
  address: hotel.address ?? '',
  description: hotel.description ?? '',
  starRating: String(hotel.starRating),
  phone: hotel.phone ?? '',
  checkInTime: hotel.checkInTime ?? '',
  checkOutTime: hotel.checkOutTime ?? '',
  houseRules: hotel.houseRules ?? '',
  amenityIds: byNumber(hotel.amenityIds),
})
export const roomForm = (room: Room): RoomForm => ({
  roomNumber: room.roomNumber,
  roomType: room.roomType,
  capacity: String(room.capacity),
  price: String(room.price),
  features: room.features ?? '',
})

/** What the server will have after saving this, so that the two can be compared. */
export const tidyHotel = (form: HotelForm): HotelForm => ({
  name: form.name.trim(),
  city: form.city.trim(),
  address: form.address.trim(),
  description: form.description.trim(),
  starRating: form.starRating,
  phone: form.phone.trim(),
  checkInTime: form.checkInTime,
  checkOutTime: form.checkOutTime,
  houseRules: form.houseRules.trim(),
  amenityIds: byNumber(form.amenityIds),
})
export const tidyRoom = (form: RoomForm): RoomForm => ({
  roomNumber: form.roomNumber.trim(),
  roomType: form.roomType,
  capacity: String(Number(form.capacity)),
  price: String(Number(form.price)),
  features: form.features.trim(),
})

export const hotelRequest = (form: HotelForm): Schemas['HotelRequest'] => ({
  ...form,
  starRating: Number(form.starRating),
  amenityIds: [...form.amenityIds],
})
export const roomRequest = (form: RoomForm): Schemas['RoomRequest'] => ({ ...form, capacity: Number(form.capacity), price: Number(form.price) })

/** The same limits as HotelRequest.java. */
export function hotelErrors(form: HotelForm): Errors<HotelForm> {
  const errors: Errors<HotelForm> = {}
  if (!form.name.trim()) errors.name = "Enter the hotel's name."
  if (!form.city.trim()) errors.city = 'Enter the city.'
  const phone = phoneProblem(form.phone)
  if (phone) errors.phone = phone
  return errors
}

/** The same limits as RoomRequest.java, which would also take a price of 0. */
export function roomErrors(form: RoomForm): Errors<RoomForm> {
  const errors: Errors<RoomForm> = {}
  if (!form.roomNumber.trim()) errors.roomNumber = 'Enter the room number.'
  if (!/^\d{1,3}$/.test(form.capacity.trim()) || Number(form.capacity) < 1 || Number(form.capacity) > 100) errors.capacity = 'Enter a number from 1 to 100.'
  const price = priceOf(form.price)
  if (price === null) errors.price = 'Enter a price such as 120 or 99.50, below 100,000,000.'
  return errors
}

/** Above 0, at most 8 digits before the point and 2 after it, as the backend stores it. */
export function priceOf(text: string): number | null {
  const price = text.trim()
  return /^\d{1,8}(\.\d{1,2})?$/.test(price) && Number(price) > 0 ? Number(price) : null
}

/** "2" before "10", "A2" before "A10". */
export const byRoomNumber = (a: { roomNumber: string }, b: { roomNumber: string }) =>
  a.roomNumber.localeCompare(b.roomNumber, 'en', { numeric: true })
