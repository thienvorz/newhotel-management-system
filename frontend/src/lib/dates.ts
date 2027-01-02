/** Days as "YYYY-MM-DD", the way the API sends them. A Date would bring a time zone, and with it off-by-one days. */
export type Day = string

export const MAX_NIGHTS = 30
const DAY_MS = 86_400_000

/** Days since 1970, or NaN if this is not a day that exists. */
function toNumber(day: Day): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NaN
  const ms = Date.parse(`${day}T00:00:00Z`)
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(day) ? ms / DAY_MS : NaN
}

const fromNumber = (n: number): Day => new Date(n * DAY_MS).toISOString().slice(0, 10)

export const isDay = (value: string): value is Day => !Number.isNaN(toNumber(value))
export const addDays = (day: Day, days: number): Day => fromNumber(toNumber(day) + days)
export const nightsBetween = (checkIn: Day, checkOut: Day): number => toNumber(checkOut) - toNumber(checkIn)

export function isStay(checkIn: Day, checkOut: Day): boolean {
  const nights = nightsBetween(checkIn, checkOut)
  return nights >= 1 && nights <= MAX_NIGHTS
}

/** From the calendar widget, which uses local midnight. */
export const dayOf = (date: Date): Day =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

export const localDate = (day: Day): Date => new Date(`${day}T00:00:00`)

/** Today for the backend, which runs in UTC. */
export const serverToday = (now = new Date()): Day => now.toISOString().slice(0, 10)

/**
 * The first day that can be booked. The backend only takes check-ins after its own today, which is
 * in UTC; west of it, tomorrow here can still be today there.
 */
export function firstCheckIn(now = new Date()): Day {
  const here = addDays(dayOf(now), 1)
  const there = addDays(serverToday(now), 1)
  return here > there ? here : there
}

const format = new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export const formatDay = (day: Day): string => format.format(toNumber(day) * DAY_MS)

const timeFormat = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' })
/** "14:00" becomes "2:00 PM". A time on the hotel's clock, so it is not converted. */
export const formatTime = (time: string): string => timeFormat.format(new Date(`1970-01-01T${time}Z`)).replace(/\s/g, ' ')

const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' })
/** The day of a moment, on the clock of this device. */
export const formatDate = (moment: string): string => dateFormat.format(Date.parse(moment))
