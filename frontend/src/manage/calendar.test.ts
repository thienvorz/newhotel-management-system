import { expect, test } from 'vitest'
import { asked, buildRows, isHeld, moveTo, nightLabel, parsePeriod, periodParams, type Block } from './calendar.ts'
import type { Room } from './forms.ts'

const room = (id: number, roomNumber: string, status: Room['status'] = 'AVAILABLE'): Room => ({ id, hotelId: 1, roomNumber, roomType: 'DELUXE', capacity: 2, price: 100, status, features: null, version: 0 })
const block = (roomId: number, firstNight: string, lastNight: string, patch: Partial<Block> = {}): Block => ({
  roomId, firstNight, lastNight, reservationId: 7, reservationStatus: 'CONFIRMED', guestName: 'An', flashSaleId: null, flashSaleName: null, ...patch,
})
const held = { reservationId: null, reservationStatus: null, guestName: null, flashSaleId: 3, flashSaleName: 'Spring' }
const period = { from: '2027-01-10', days: 14 } as const

test('puts every night of every room in its place', () => {
  const rows = buildRows({ rooms: [room(2, '10'), room(1, '9')], blocks: [block(1, '2027-01-11', '2027-01-12'), block(1, '2027-01-13', '2027-01-13', held)] }, period)
  expect(rows.map((row) => row.room.roomNumber)).toEqual(['9', '10'])
  expect(rows[0]!.nights.map((span) => (!span ? '.' : isHeld(span.block) ? 'h' : 'b')).join('')).toBe('.bbh..........')
  expect(rows[1]!.nights).toEqual(Array(14).fill(undefined))
})

test('knows which stays go on beyond the days shown', () => {
  expect(asked(period)).toEqual(['2027-01-09', '2027-01-24'])
  const [row] = buildRows({ rooms: [room(1, '1')], blocks: [block(1, '2027-01-09', '2027-01-10'), block(1, '2027-01-23', '2027-01-24')] }, period)
  expect(row!.spans).toMatchObject([
    { first: 0, last: 0, startsBefore: true, endsAfter: false },
    { first: 13, last: 13, startsBefore: false, endsAfter: true },
  ])
})

test('leaves out nights just outside, and rooms it does not know', () => {
  const blocks = [block(1, '2027-01-09', '2027-01-09'), block(1, '2027-01-24', '2027-01-24'), block(5, '2027-01-10', '2027-01-12')]
  expect(buildRows({ rooms: [room(1, '1')], blocks }, period)[0]!.spans).toEqual([])
})

test('says in words what the colors show', () => {
  const [row] = buildRows({ rooms: [room(1, '1', 'MAINTENANCE')], blocks: [block(1, '2027-01-10', '2027-01-10'), block(1, '2027-01-11', '2027-01-11', held)] }, period)
  const label = (night: number, day: string) => nightLabel(row!, day, night)
  expect(label(0, '2027-01-10')).toBe('Room 1, Deluxe, maintenance, night of Sun, Jan 10, 2027: Confirmed, An')
  expect(label(1, '2027-01-11')).toContain('Held for a flash sale, Spring')
  expect(label(2, '2027-01-12')).toMatch(/: Free$/)
})

test('moves like a spreadsheet and stays inside', () => {
  const at = { row: 5, night: 5 }
  const go = (key: string, ctrl = false, from = at) => moveTo(key, ctrl, from, 200, 90, 10)
  expect(go('ArrowDown')).toEqual({ row: 6, night: 5 })
  expect(go('ArrowLeft')).toEqual({ row: 5, night: 4 })
  expect(go('PageDown')).toEqual({ row: 15, night: 5 })
  expect(go('PageUp')).toEqual({ row: 0, night: 5 })
  expect(go('End')).toEqual({ row: 5, night: 89 })
  expect(go('End', true)).toEqual({ row: 199, night: 89 })
  expect(go('Home', true)).toEqual({ row: 0, night: 0 })
  expect(go('ArrowUp', false, { row: 0, night: 0 })).toEqual({ row: 0, night: 0 })
  expect(go('a')).toBeNull()
  expect(go('constructor')).toBeNull()
})

test('reads the period from the address', () => {
  const parse = (query: string) => parsePeriod(new URLSearchParams(query), '2027-01-10')
  expect(parse('')).toEqual({ from: '2027-01-10', days: 30 })
  expect(parse('from=2027-02-30&days=9999')).toEqual({ from: '2027-01-10', days: 30 })
  expect(parse(periodParams({ from: '2027-02-01', days: 90 }, '2027-01-10'))).toEqual({ from: '2027-02-01', days: 90 })
  expect(periodParams({ from: '2027-01-10', days: 30 }, '2027-01-10')).toBe('?')
})
