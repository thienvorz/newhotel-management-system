import { expect, it } from 'vitest'
import { formatLeft, pageTime, secondsUntil } from './clock.ts'
import { isFrom, LOBBY_MS, phaseOf } from './sale.ts'

it('knows what is possible at which moment', () => {
  const sale = { opens: LOBBY_MS + 1000, closes: LOBBY_MS + 2000 }
  const at = (now: number) => phaseOf(sale, now)
  expect([at(0), at(999), at(1000), at(sale.opens - 1), at(sale.opens), at(sale.closes - 1), at(sale.closes)]).toEqual(['soon', 'soon', 'lobby', 'lobby', 'open', 'open', 'over'])
  expect(phaseOf({ opens: 5000, closes: 1000 }, 2000)).toBe('over') // ended by the manager before it opened
})

it('counts down', () => {
  expect([0, 5, 65, 3600, 3725, 86_399, 86_400, 97_200].map(formatLeft)).toEqual(['0:00', '0:05', '1:05', '1:00:00', '1:02:05', '23:59:59', '1d 0h', '1d 3h'])
  expect([secondsUntil(1500, 0), secondsUntil(1000, 0), secondsUntil(0, 1000)]).toEqual([2, 1, 0])
})

it("goes by the server's clock, not by that of the device", () => {
  const toPageTime = pageTime(new Response(null, { headers: { Date: 'Tue, 01 Jan 2030 10:00:00 GMT' } }))
  const ahead = toPageTime('2030-01-01T10:01:00Z') - performance.now()
  expect(ahead).toBeGreaterThan(59_000)
  expect(ahead).toBeLessThan(60_000)
})

it('recognises a booking from a sale, as bookings do not say where they are from', () => {
  const offer = { hotelId: 1, checkIn: '2030-05-01', checkOut: '2030-05-03', price: 50.1, roomType: 'DELUXE', capacity: 2 } as const
  const sale = { ...offer, id: 9, hotelName: 'H', name: 'S', rooms: 3, roomsLeft: 1, startsAt: '', endsAt: '' }
  const trip = { id: 5, customerId: 1, hotelId: 1, roomId: 7, checkIn: '2030-05-01', checkOut: '2030-05-03', guests: 2, totalAmount: 100.2, pointsUsed: 0, amountDue: 100.2, status: 'CANCELLED', expiresAt: null } as const
  const room = { id: 7, hotelId: 1, roomNumber: '101', roomType: 'DELUXE', capacity: 2, price: 80, features: null, status: 'AVAILABLE', version: 0 } as const
  expect(isFrom(sale, trip, room)).toBe(true)
  expect(isFrom(sale, trip, undefined)).toBe(false)
  expect(isFrom(sale, trip, { ...room, price: 50.1 })).toBe(false) // an ordinary booking, which just costs the same
  expect(isFrom(sale, trip, { ...room, roomType: 'SUITE' })).toBe(false)
  expect(isFrom(sale, { ...trip, totalAmount: 160 }, room)).toBe(false)
  expect(isFrom(sale, { ...trip, checkOut: '2030-05-04' }, room)).toBe(false)
})
