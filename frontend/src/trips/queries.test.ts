import { expect, it } from 'vitest'
import { canCancel, wasNeverPaid, type Trip } from './queries.ts'

const trip = (patch: Partial<Trip>): Trip => ({
  id: 1, customerId: 1, hotelId: 1, roomId: 1, checkIn: '2030-05-02', checkOut: '2030-05-04', guests: 1, totalAmount: 100, pointsUsed: 0, amountDue: 100, status: 'CONFIRMED', expiresAt: null, ...patch,
})

it('lets a paid booking be cancelled until the day before check-in, in UTC', () => {
  expect(canCancel(trip({}), new Date('2030-05-01T23:59:59Z'))).toBe(true)
  expect(canCancel(trip({}), new Date('2030-05-02T00:00:00Z'))).toBe(false)
})

it.each(['CHECKED_IN', 'CHECKED_OUT', 'COMPLETED', 'CANCELLED'] as const)('does not offer to cancel when %s', (status) => {
  expect(canCancel(trip({ status }), new Date('2030-01-01'))).toBe(false)
})

it('tells an unpaid booking from a refunded one', () => {
  expect(wasNeverPaid(trip({ status: 'CANCELLED', expiresAt: '2030-01-01T00:00:00Z' }))).toBe(true)
  expect(wasNeverPaid(trip({ status: 'CANCELLED' }))).toBe(false)
  expect(wasNeverPaid(trip({ status: 'PAYMENT_PENDING', expiresAt: '2030-01-01T00:00:00Z' }))).toBe(false)
})
