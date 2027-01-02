import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { addDays, serverToday } from '../lib/dates.ts'
import { server } from '../test/server.ts'
import { act } from './desk.ts'
import type { Booking } from './queries.ts'

const DESK = '*/api/v1/manager/hotels/7/reservations'
const today = serverToday()
const booking: Booking = {
  id: 150, roomId: 1, roomNumber: '101', guestName: 'An', guestEmail: 'an@example.com',
  checkIn: today, checkOut: addDays(today, 2), guests: 2, totalAmount: 200, pointsUsed: 0, status: 'CONFIRMED',
}
const conflict = () => HttpResponse.json({ message: 'whatever' }, { status: 409 })

/** 150 bookings on the same day. Ours is the last, on the second page. */
function serve(now: Partial<Booking>, answer: () => Response) {
  const pages: string[] = []
  let sent = 0
  server.use(
    http.get(DESK, ({ request }) => {
      const query = new URL(request.url).searchParams
      pages.push(query.get('page') ?? '')
      const page = Number(query.get('page'))
      const all = Array.from({ length: 150 }, (_, i) => ({ ...booking, id: i + 1, ...(i === 149 && now) }))
      return HttpResponse.json({ content: all.slice(page * 100, page * 100 + 100), page, size: 100, totalElements: 150, totalPages: 2, last: page === 1 })
    }),
    http.post(`${DESK}/150/:action`, () => {
      sent++
      return answer()
    }),
  )
  return { pages, sent: () => sent }
}

test('asks nothing more when the server says yes', async () => {
  const { pages } = serve({}, () => HttpResponse.json({}))
  expect(await act(7, booking, 'check-in', [0])).toEqual({ kind: 'done' })
  expect(pages).toEqual([])
})

test('a refusal because it was already done is a success, also when the booking is on a later page', async () => {
  const { pages } = serve({ status: 'CHECKED_IN' }, conflict)
  expect(await act(7, booking, 'check-in', [0])).toEqual({ kind: 'done' })
  expect(pages).toEqual(['0', '1'])
})

test('a lost answer is looked up, not sent again', async () => {
  const { sent } = serve({ status: 'CHECKED_OUT' }, () => HttpResponse.error())
  expect(await act(7, { ...booking, status: 'CHECKED_IN' }, 'check-out', [0])).toEqual({ kind: 'done' })
  expect(sent()).toBe(1)
})

test('is unsure when the answer was lost and nothing has changed yet', async () => {
  serve({}, () => HttpResponse.error())
  expect(await act(7, booking, 'check-in', [0, 0])).toEqual({ kind: 'unsure' })
})

test('tells the reasons for a refusal apart without reading the message', async () => {
  serve({ status: 'CANCELLED' }, conflict)
  expect(await act(7, booking, 'check-in', [0])).toEqual({ kind: 'changed', status: 'CANCELLED' })
  serve({}, conflict)
  expect(await act(7, booking, 'check-in', [0])).toEqual({ kind: 'occupied' })
  expect(await act(7, { ...booking, checkIn: addDays(today, 1) }, 'check-in', [0])).toEqual({ kind: 'not-today' })
})
