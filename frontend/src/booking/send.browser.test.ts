import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { server } from '../test/server.ts'
import { deleteIntent, readIntent, saveIntent, type Intent, type Order } from './intents.ts'
import { sendOrder } from './send.ts'

const order: Order = { hotelId: 1, roomId: 7, checkIn: '2030-05-01', checkOut: '2030-05-04', guests: 2, gateway: 'STRIPE', expectedTotal: 300 }
const booking = { id: 42, status: 'PAYMENT_PENDING' }
const conflict = () => HttpResponse.json({ status: 409, message: 'whatever' }, { status: 409 })
const booked = () => HttpResponse.json(booking)
const lost = () => HttpResponse.error()
const broken = () => new HttpResponse('<html>', { status: 502 })

let serial = 0
const newIntent = (): Intent => ({ ...order, key: `key-${serial++}`, createdAt: 0 })

/** Gives these answers in turn, the last one for ever. "price" is null if the room is taken. */
function backend(answers: (() => Response)[], price: number | null = 100) {
  const keys: (string | null)[] = []
  server.use(
    http.post('/api/v1/reservations', ({ request }) => {
      keys.push(request.headers.get('Idempotency-Key'))
      return answers[Math.min(keys.length, answers.length) - 1]!()
    }),
    http.get('/api/v1/hotels/1/rooms', () => HttpResponse.json(price === null ? [] : [{ id: 7, price }])),
  )
  return keys
}
const send = (intent: Intent, sentBefore = false) => sendOrder(intent, sentBefore, [0, 0, 0])

describe('sending an order', () => {
  it.each([
    ['the answer is lost', [lost, booked]],
    ['the server has a problem', [broken, broken, booked]],
    ['the lost attempt is still being processed', [lost, conflict, conflict, booked]],
  ])('uses the same key again when %s', async (_, answers) => {
    const keys = backend(answers)
    const intent = newIntent()
    expect(await send(intent)).toEqual({ kind: 'booked', booking })
    expect(keys).toEqual(answers.map(() => intent.key))
  })

  it('sends once however often it is asked', async () => {
    const keys = backend([booked])
    const intent = newIntent()
    expect(await Promise.all([send(intent), send(intent), send(intent)])).toEqual(Array(3).fill({ kind: 'booked', booking }))
    expect(keys).toHaveLength(1)
  })

  it('gives up without a verdict while there is no connection', async () => {
    const keys = backend([lost])
    expect(await send(newIntent())).toEqual({ kind: 'unsure' })
    expect(keys).toHaveLength(4)
  })

  it.each([
    ['sold-out', null],
    ['price-changed', 110],
    ['busy', 100],
  ] as const)('tells from the list of rooms that it is %s', async (refusal, price) => {
    backend([conflict], price)
    expect(await send(newIntent())).toEqual({ kind: 'refused', refusal })
  })

  it('finds its own booking behind a room that looks sold out', async () => {
    // Two tabs, same key: the other one won.
    backend([conflict, booked], null)
    expect(await send(newIntent())).toEqual({ kind: 'booked', booking })
  })

  it('reaches no verdict while an earlier attempt may still be holding the room', async () => {
    backend([conflict])
    expect(await send(newIntent(), true)).toEqual({ kind: 'unsure' })
  })

  it('takes a refusal for an answer', async () => {
    const keys = backend([() => HttpResponse.json({ status: 400, message: '' }, { status: 400 })])
    expect(await send(newIntent())).toEqual({ kind: 'refused', refusal: 'invalid' })
    expect(keys).toHaveLength(1)
  })

  it('sends the points, and tells when there are too few of them', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post('/api/v1/reservations', async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json({ status: 422, message: '' }, { status: 422 })
      }),
    )
    expect(await send({ ...newIntent(), points: 1500 })).toEqual({ kind: 'refused', refusal: 'points' })
    await send(newIntent()) // saved before there were points
    expect(bodies).toMatchObject([{ expectedTotal: 300, points: 1500 }, { expectedTotal: 300, points: 0 }])
  })
})

describe('the saved order', () => {
  const email = 'an@example.com'
  beforeEach(async () => {
    const left = await readIntent(email)
    if (left) await deleteIntent(email, left.key)
  })

  it('is the same one for everybody who saves at the same moment', async () => {
    const saved = await Promise.all(Array.from({ length: 5 }, () => saveIntent(email, order)))
    expect(new Set(saved.map(({ intent }) => intent.key)).size).toBe(1)
    expect(saved.filter(({ isNew }) => isNew)).toHaveLength(1)
  })

  it('blocks another order until it is settled, but not for other accounts', async () => {
    const { intent } = await saveIntent(email, order)
    expect(await saveIntent(email, { ...order, roomId: 8 })).toEqual({ intent, isNew: false })
    const other = await saveIntent('binh@example.com', order)
    expect(other.isNew).toBe(true)
    await deleteIntent('binh@example.com', other.intent.key)
  })

  it('is deleted only by its own key', async () => {
    const { intent } = await saveIntent(email, order)
    await deleteIntent(email, 'another')
    expect(await readIntent(email)).toEqual(intent)
    await deleteIntent(email, intent.key)
    expect(await readIntent(email)).toBeNull()
  })
})
