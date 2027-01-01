import { expect, test } from 'vitest'
import { deskState, nightsLeft } from './desk.ts'

const stay = (status: 'CONFIRMED' | 'CHECKED_IN' | 'PAYMENT_PENDING' | 'CHECKED_OUT') => ({ status, checkIn: '2027-01-10', checkOut: '2027-01-12' })
const on = (day: string, here = day) => deskState(stay('CONFIRMED'), day, here)

test('guests check in on any day of their stay but the last', () => {
  expect(['2027-01-09', '2027-01-10', '2027-01-11', '2027-01-12'].map((day) => on(day))).toEqual([null, 'check-in', 'check-in', 'missed'])
})

test('says so when the day has begun here but not on the server', () => {
  expect(on('2027-01-09', '2027-01-10')).toBe('waiting')
})

test('only guests in the house check out, however late', () => {
  expect(deskState(stay('CHECKED_IN'), '2027-01-20', '2027-01-20')).toBe('check-out')
  expect(deskState(stay('PAYMENT_PENDING'), '2027-01-10', '2027-01-10')).toBeNull()
  expect(deskState(stay('CHECKED_OUT'), '2027-01-10', '2027-01-10')).toBeNull()
})

test('counts the nights given up, tonight included', () => {
  expect(['2027-01-10', '2027-01-11', '2027-01-12', '2027-01-15'].map((day) => nightsLeft(stay('CHECKED_IN'), day))).toEqual([2, 1, 0, 0])
})
