import { expect, test } from 'vitest'
import type { Room } from './forms.ts'
import { readLocal } from './localTime.ts'
import { byKind, EMPTY_SALE, saleErrors, type SaleForm } from './saleForm.ts'

/** Minutes from local time to UTC, as getTimezoneOffset() would give them in that zone. */
const offsetIn = (timeZone: string) => (ms: number) => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(ms)
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return (ms - Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))) / 60_000
}
const saigon = offsetIn('Asia/Ho_Chi_Minh')
const newYork = offsetIn('America/New_York')
const utc: (ms: number) => number = () => 0
const iso = (text: string, zone: (ms: number) => number) => {
  const time = readLocal(text, zone)
  return 'ms' in time ? `${time.kind} ${new Date(time.ms).toISOString().slice(0, 16)}` : time.kind
}

test('turns the time on the wall into UTC', () => {
  expect(iso('2027-01-10T05:00', saigon)).toBe('ok 2027-01-09T22:00')
  expect(iso('2027-01-10T20:00', newYork)).toBe('ok 2027-01-11T01:00')
  expect(iso('2027-07-10T20:00', newYork)).toBe('ok 2027-07-11T00:00')
  for (const text of ['', '2027-01-10', 'soon']) expect(iso(text, utc)).toBe('empty')
})

test('notices the hour that is skipped and the one that comes twice', () => {
  expect(iso('2027-03-14T01:59', newYork)).toBe('ok 2027-03-14T06:59')
  expect(iso('2027-03-14T02:30', newYork)).toBe('skipped')
  expect(iso('2027-03-14T03:00', newYork)).toBe('ok 2027-03-14T07:00')
  expect(iso('2027-11-07T01:30', newYork)).toBe('twice 2027-11-07T05:30')
  expect(iso('2027-11-07T02:00', newYork)).toBe('ok 2027-11-07T07:00')
})

const room = (id: number, price = 100, capacity = 2): Room => ({ id, hotelId: 1, roomNumber: String(id), roomType: 'DELUXE', capacity, price, status: 'AVAILABLE', features: null, version: 0 })
const now = Date.parse('2027-01-01T00:00:00Z')
const good: SaleForm = { name: 'Spring', stay: { checkIn: '2027-01-10', checkOut: '2027-01-12' }, rooms: [room(1), room(2, 80)], price: '79.99', startsAt: '2027-01-05T10:00', endsAt: '2027-01-05T12:00' }
const wrong = (patch: Partial<SaleForm>, zone = utc) => saleErrors({ ...good, ...patch }, now, zone)

test('accepts what the backend accepts', () => {
  expect(wrong({})).toEqual({})
  expect(Object.keys(saleErrors(EMPTY_SALE, now, utc)).sort()).toEqual(['endsAt', 'name', 'price', 'rooms', 'startsAt', 'stay'])
})

test('the price must be below that of every room', () => {
  expect(wrong({ price: '80' }).price).toContain('usual price of room 2')
  expect(wrong({ price: '0' }).price).toBeDefined()
})

test('all rooms must be alike', () => {
  expect(wrong({ rooms: [room(1), room(2, 100, 3)] }).rooms).toContain('same type')
  expect([...byKind([room(1), room(2, 90, 3), room(3)]).values()].map((rooms) => rooms.map(({ id }) => id))).toEqual([[1, 3], [2]])
})

test('opens in the future and ends after that', () => {
  expect(wrong({ startsAt: '2027-01-01T00:00' }).startsAt).toBe('This is in the past.')
  expect(wrong({ endsAt: good.startsAt }).endsAt).toContain('after it opens')
})

test('is over before the check-in day begins in UTC, whatever the day is here', () => {
  expect(wrong({ endsAt: '2027-01-09T23:59' })).toEqual({})
  expect(wrong({ endsAt: '2027-01-10T00:00' }).endsAt).toContain('in UTC')
  // 06:59 on the check-in day in Saigon is still the day before in UTC.
  expect(wrong({ endsAt: '2027-01-10T06:59' }, saigon)).toEqual({})
  expect(wrong({ endsAt: '2027-01-10T07:00' }, saigon).endsAt).toBeDefined()
  // 19:00 on the day before in New York is already the check-in day.
  expect(wrong({ endsAt: '2027-01-09T19:00' }, newYork).endsAt).toBeDefined()
})
