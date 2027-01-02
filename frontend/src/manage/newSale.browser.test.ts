import { http, HttpResponse } from 'msw'
import { beforeEach, expect, test } from 'vitest'
import type { components } from '../api/schema'
import { addDays, serverToday } from '../lib/dates.ts'
import { server } from '../test/server.ts'
import type { Room } from './forms.ts'
import { createSale, endSale, saleDrafts, saleKey } from './newSale.ts'
import type { SaleForm } from './saleForm.ts'

type Schemas = components['schemas']
type Sale = Schemas['FlashSaleResponse']

const room = (id: number, price = 100): Room => ({ id, hotelId: 7, roomNumber: `10${id}`, roomType: 'DELUXE', capacity: 2, price, status: 'AVAILABLE', features: null, version: 0 })
const checkIn = addDays(serverToday(), 20)
const form: SaleForm = {
  name: 'Spring', stay: { checkIn, checkOut: addDays(checkIn, 2) }, rooms: [room(1), room(2)], price: '59.50',
  startsAt: `${addDays(checkIn, -5)}T10:00`, endsAt: `${addDays(checkIn, -5)}T12:00`,
}
let email = ''
let free: Room[] = []
let sales: Sale[] = []
let posts = 0
let mode: 'answer' | 'lose the answer' | 'lose the request' = 'answer'

beforeEach(() => {
  email = `${crypto.randomUUID()}@example.com`
  free = [room(1), room(2), room(3)]
  posts = 0
  mode = 'answer'
  const old = { hotelId: 7, hotelName: 'H', name: 'Spring', roomType: 'DELUXE', capacity: 2, checkIn, checkOut: addDays(checkIn, 2), price: 59.5, rooms: 2, roomsLeft: 0 } as const
  sales = Array.from({ length: 60 }, (_, i) => ({ ...old, id: i + 1, startsAt: '2026-01-01T00:00:00Z', endsAt: '2026-01-02T00:00:00Z' })) // more than one page of 50
  server.use(
    http.get('*/api/v1/hotels/7/rooms', () => HttpResponse.json(free)),
    http.get('*/api/v1/manager/hotels/7/flash-sales', ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get('page'))
      return HttpResponse.json({ content: sales.slice(page * 50, page * 50 + 50), last: (page + 1) * 50 >= sales.length })
    }),
    http.post('*/api/v1/manager/hotels/7/flash-sales', async ({ request }) => {
      posts++
      if (mode === 'lose the request') return HttpResponse.error()
      const { roomIds, ...body } = (await request.json()) as Schemas['FlashSaleRequest']
      if (!roomIds.every((id) => free.some((candidate) => candidate.id === id))) return HttpResponse.json({}, { status: 409 })
      free = free.filter(({ id }) => !roomIds.includes(id))
      const sale: Sale = { ...old, ...body, id: 100, rooms: roomIds.length, roomsLeft: roomIds.length }
      sales.push(sale)
      return mode === 'lose the answer' ? HttpResponse.error() : HttpResponse.json(sale)
    }),
  )
})
const made = () => sales.filter(({ id }) => id === 100).length

test('a double click makes one sale', async () => {
  const [first, second] = await Promise.all([createSale(email, 7, form), createSale(email, 7, form)])
  expect(first).toEqual({ kind: 'created', id: 100 })
  expect(second).toMatchObject({ kind: 'gone' })
  expect(posts).toBe(1)
})

test('finds its sale on the last page when the answer is lost, not an older one like it', async () => {
  mode = 'lose the answer'
  expect(await createSale(email, 7, form, [0])).toEqual({ kind: 'created', id: 100 })
  expect(posts).toBe(1)
  expect(await saleDrafts.check(saleKey(email, 7))).toBeNull()
})

test('after a reload it looks, and sends nothing until told to', async () => {
  mode = 'lose the request'
  expect(await createSale(email, 7, form, [0])).toMatchObject({ kind: 'unsure' })
  expect(await saleDrafts.check(saleKey(email, 7))).toMatchObject({ kind: 'unsure' })
  expect(posts).toBe(1)
  mode = 'answer'
  expect(await saleDrafts.sendAgain(saleKey(email, 7))).toEqual({ kind: 'created', id: 100 })
  expect(made()).toBe(1)
})

test('a refusal of the second attempt because the first went through is a success', async () => {
  mode = 'lose the request'
  await createSale(email, 7, form, [0])
  mode = 'answer'
  // The first attempt arrives late, between our last look and the second attempt.
  server.use(
    http.post('*/api/v1/manager/hotels/7/flash-sales', async ({ request }) => {
      const { roomIds, ...body } = (await request.json()) as Schemas['FlashSaleRequest']
      sales.push({ ...sales[0]!, ...body, id: 100, rooms: roomIds.length })
      return HttpResponse.json({}, { status: 409 })
    }),
  )
  expect(await saleDrafts.sendAgain(saleKey(email, 7))).toEqual({ kind: 'created', id: 100 })
})

test('names the rooms that are taken or became too cheap, and sends nothing', async () => {
  free = [room(1), room(3)]
  expect(await createSale(email, 7, form)).toEqual({ kind: 'gone', rooms: [room(2)] })
  free = [room(1, 50), room(2)]
  expect(await createSale(email, 7, form)).toEqual({ kind: 'gone', rooms: [room(1)] })
  expect(posts).toBe(0)
})

test('names them too when someone is faster in the last moment', async () => {
  server.use(
    http.post('*/api/v1/manager/hotels/7/flash-sales', () => {
      free = [room(1)]
      return HttpResponse.json({}, { status: 409 })
    }),
  )
  expect(await createSale(email, 7, form)).toEqual({ kind: 'gone', rooms: [room(2)] })
  expect(await saleDrafts.check(saleKey(email, 7))).toBeNull()
})

test('a sale that is over has been ended, whatever became of the answer', async () => {
  server.use(http.delete('*/api/v1/manager/hotels/7/flash-sales/:id', () => HttpResponse.error()))
  await expect(endSale(7, 60)).resolves.toBeUndefined()
  sales.push({ ...sales[0]!, id: 100, endsAt: '2100-01-01T00:00:00Z' })
  await expect(endSale(7, 100)).rejects.toThrow()
})
