import type { components } from '../api/schema'
import { firstCheckIn, isDay, isStay, type Day } from '../lib/dates.ts'
import { AMENITIES, ROOM_TYPES } from '../lib/labels.ts'

type RoomType = components['schemas']['RoomResponse']['roomType']

export const SORTS = {
  'starRating,desc': 'Highest hotel class',
  'guestRating,desc': 'Best guest rating',
  'price,asc': 'Lowest price',
  'price,desc': 'Highest price',
} as const
export type Sort = keyof typeof SORTS

/** To choose the lowest guest rating from. */
export const GUEST_RATINGS: readonly number[] = [4.5, 4, 3.5, 3]

export interface Criteria {
  city?: string
  checkIn?: Day
  checkOut?: Day
  guests?: number
  minPrice?: number
  maxPrice?: number
  /** The class of the hotel. */
  starRating?: number
  /** The average of its reviews. */
  minGuestRating?: number
  amenityIds?: number[]
  roomType?: RoomType
  sort: Sort
  /** Counted from 0, as in the API; the address bar counts from 1. */
  page: number
}

const has = <T extends object>(object: T, key: string): key is string & keyof T => Object.hasOwn(object, key)

function numberIn(params: URLSearchParams, name: string, min: number, max: number, integer = true): number | undefined {
  const text = params.get(name)
  if (!text) return undefined
  const value = Number(text)
  return Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value)) ? value : undefined
}

/** People edit, share and bookmark addresses, so whatever makes no sense (any more) is dropped. */
export function parseCriteria(params: URLSearchParams, now = new Date()): Criteria {
  const criteria: Criteria = { sort: 'starRating,desc', page: (numberIn(params, 'page', 1, 1_000_000) ?? 1) - 1 }

  const city = params.get('city')?.trim().slice(0, 128)
  if (city) criteria.city = city

  const checkIn = params.get('checkIn') ?? ''
  const checkOut = params.get('checkOut') ?? ''
  if (isDay(checkIn) && isDay(checkOut) && isStay(checkIn, checkOut) && checkIn >= firstCheckIn(now)) {
    criteria.checkIn = checkIn
    criteria.checkOut = checkOut
  }

  criteria.guests = numberIn(params, 'guests', 1, 20)
  criteria.minPrice = numberIn(params, 'minPrice', 0, 99_999_999, false)
  criteria.maxPrice = numberIn(params, 'maxPrice', 0, 99_999_999, false)
  criteria.starRating = numberIn(params, 'stars', 1, 5)
  criteria.minGuestRating = GUEST_RATINGS.find((rating) => String(rating) === params.get('rating'))

  const amenityIds = [...new Set((params.get('amenities') ?? '').split(',').map(Number))].filter((id) => AMENITIES.has(id)).sort()
  if (amenityIds.length) criteria.amenityIds = amenityIds

  const roomType = params.get('type') ?? ''
  if (has(ROOM_TYPES, roomType)) criteria.roomType = roomType
  const sort = params.get('sort') ?? ''
  if (has(SORTS, sort)) criteria.sort = sort

  return Object.fromEntries(Object.entries(criteria).filter(([, value]) => value !== undefined)) as unknown as Criteria
}

/** Leaves out defaults, so equal searches have equal addresses. */
export function toParams(c: Criteria): URLSearchParams {
  const params = new URLSearchParams()
  const set = (name: string, value: string | number | undefined) => {
    if (value !== undefined && value !== '') params.set(name, String(value))
  }
  set('city', c.city)
  set('checkIn', c.checkIn)
  set('checkOut', c.checkOut)
  set('guests', c.guests)
  set('minPrice', c.minPrice)
  set('maxPrice', c.maxPrice)
  set('stars', c.starRating)
  set('rating', c.minGuestRating)
  set('amenities', c.amenityIds?.join(','))
  set('type', c.roomType)
  if (c.sort !== 'starRating,desc') set('sort', c.sort)
  if (c.page > 0) set('page', c.page + 1)
  return params
}
