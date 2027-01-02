import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { ApiFailure } from '../api/failure.ts'
import { server } from '../test/server.ts'
import { sendReply, type HotelReview } from './reviews.ts'

const review: HotelReview = {
  id: 30, reservationId: 5, guestName: 'An', checkIn: '2027-01-01', checkOut: '2027-01-02', rating: 2, comment: 'Loud',
  createdAt: '2027-01-02T10:00:00Z', editedAt: null, reply: null, repliedAt: null, hiddenReason: null, version: 3,
}

/** @param now the review as it is when it is read again; without one, the list starts with an older review */
function serve(answer: () => Response, now?: Partial<HotelReview>) {
  const asked: string[] = []
  server.use(
    http.put('*/api/v1/manager/hotels/7/reviews/30/reply', answer),
    http.get('*/api/v1/manager/hotels/7/reviews', ({ request }) => {
      asked.push(new URL(request.url).search)
      return HttpResponse.json({ content: [now ? { ...review, ...now } : { ...review, id: 12 }], next: null })
    }),
  )
  return asked
}
const conflict = () => HttpResponse.json({ message: 'whatever' }, { status: 409 })

test('asks nothing more when the server says yes', async () => {
  const asked = serve(() => new HttpResponse(null, { status: 204 }))
  expect(await sendReply(7, review, ' Sorry ')).toEqual({ kind: 'saved' })
  expect(asked).toEqual([])
})

test('recognises a reply whose answer got lost, also when it is sent again', async () => {
  const asked = serve(() => HttpResponse.error(), { reply: 'Sorry', version: 4 })
  expect(await sendReply(7, review, ' Sorry ')).toEqual({ kind: 'saved' })
  expect(asked).toEqual(['?before=31&size=1'])
  serve(conflict, { reply: 'Sorry', version: 4 })
  expect(await sendReply(7, review, 'Sorry')).toEqual({ kind: 'saved' })
})

test('tells when the guest has changed or deleted the review', async () => {
  const now = { comment: 'Very loud', version: 4 }
  serve(conflict, now)
  expect(await sendReply(7, review, 'Sorry')).toEqual({ kind: 'changed', now: { ...review, ...now } })
  serve(() => HttpResponse.json({}, { status: 404 }))
  expect(await sendReply(7, review, 'Sorry')).toEqual({ kind: 'changed', now: null })
})

test('does not claim anything when the reply did not arrive', async () => {
  serve(() => HttpResponse.error(), {})
  await expect(sendReply(7, review, 'Sorry')).rejects.not.toBeInstanceOf(ApiFailure)
})
