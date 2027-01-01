import type { components } from '../api/schema'
import { isDay, nightsBetween, type Day } from '../lib/dates.ts'

export type Status = components['schemas']['HotelReservationResponse']['status']

/** The other three exist in the backend but are never given to a booking. */
export const STATUSES = ['PAYMENT_PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED'] as const satisfies Status[]
/** FrontDeskService.MAX_DAYS */
export const MAX_DAYS = 366

export interface BookingFilter {
  /** Stays that touch any day from "from" to "to", arrivals and departures included. */
  from: Day
  to: Day
  status: Status | undefined
  /** Counted from 0, as in the API; the address bar counts from 1. */
  page: number
}

export const isPeriod = (from: Day, to: Day) => {
  const days = nightsBetween(from, to)
  return days >= 0 && days <= MAX_DAYS // false for days that do not exist
}

/** From 0. Anything that makes no sense is the first page. */
export function pageOf(params: URLSearchParams): number {
  const page = Number(params.get('page') ?? 1)
  return Number.isInteger(page) && page >= 1 && page <= 1_000_000 ? page - 1 : 0
}

/** Without dates, or with dates that make no sense: today. */
export function parseFilter(params: URLSearchParams, today: Day): BookingFilter {
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? from
  const period = isDay(from) && isDay(to) && isPeriod(from, to) ? { from, to } : { from: today, to: today }
  return { ...period, status: STATUSES.find((status) => status === params.get('status')), page: pageOf(params) }
}

/** Leaves the dates out when they are today, so that the address still means today tomorrow. */
export function filterParams({ from, to, status, page = 0 }: Partial<BookingFilter>, today: Day): string {
  const params = new URLSearchParams()
  if (from && to && !(from === today && to === today)) {
    params.set('from', from)
    params.set('to', to)
  }
  if (status) params.set('status', status)
  if (page > 0) params.set('page', String(page + 1))
  return `?${params}`
}
