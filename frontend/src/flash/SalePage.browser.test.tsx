import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { components } from '../api/schema'
import { loadSession } from '../session/session.ts'
import { writeTokens } from '../session/store.ts'
import { server } from '../test/server.ts'
import { accessToken } from '../test/tokens.ts'
import { buy } from './buy.ts'
import { readEntry, updateEntry, type Entry } from './entry.ts'
import { Component as SalePage } from './SalePage.tsx'

type Schemas = components['schemas']
type Status = Omit<Schemas['QueueStatus'], 'ticket' | 'pollAfterSeconds'>

/** Two years ahead of the clock of this browser: the page has to go by the server's. */
const SERVER_AHEAD = 2 * 365 * 86_400_000
const serverTime = (seconds = 0) => new Date(Date.now() + SERVER_AHEAD + seconds * 1000)
const answer = (body: unknown, status = 200) => HttpResponse.json(body as object, { status, headers: { Date: serverTime().toUTCString() } })
const nothing = (status: number) => answer({ status, message: 'whatever' }, status)

const WAITING: Status = { state: 'WAITING', ahead: 4, roomsLeft: 2 }
const ADMITTED: Status = { state: 'ADMITTED', secondsLeft: 90, roomsLeft: 1 }

/** A backend in miniature. Tests change its fields. */
let sale: Schemas['FlashSaleResponse']
let trips: Schemas['ReservationResponse'][]
let status: Status | null
let joins: number
let polls: number
let purchases: number
let email: string
let serial = 0

const trip = (id: number, state: Schemas['ReservationResponse']['status']): Schemas['ReservationResponse'] => ({
  id, customerId: 1, hotelId: 1, roomId: 7, checkIn: sale.checkIn, checkOut: sale.checkOut, guests: 1, totalAmount: 100, pointsUsed: 0, amountDue: 100, status: state, expiresAt: null,
})

beforeEach(async () => {
  const id = ++serial
  email = `an${id}@example.com` // nothing saved yet
  await writeTokens({ accessToken: accessToken(id, email), refreshToken: 'r' })
  await loadSession()
  sale = {
    id, hotelId: 1, hotelName: 'Old Quarter Hotel', name: 'New Year sale', roomType: 'DELUXE', capacity: 2, checkIn: '2099-05-01', checkOut: '2099-05-03',
    price: 50, rooms: 3, roomsLeft: 2, startsAt: serverTime(-60).toISOString(), endsAt: serverTime(600).toISOString(),
  }
  trips = []
  status = null
  joins = polls = purchases = 0
  server.use(
    http.get('/api/v1/flash-sales/:id', () => answer(sale)),
    http.post('/api/v1/flash-sales/:id/queue', () => {
      joins++
      status ??= WAITING
      return answer({ ticket: `ticket-${joins}`, pollAfterSeconds: 1, ...status })
    }),
    http.get('/api/v1/flash-sales/:id/queue/:ticket', ({ params }) => {
      polls++
      return status ? answer({ ticket: params.ticket, pollAfterSeconds: 1, ...status }) : nothing(404)
    }),
    http.post('/api/v1/flash-sales/:id/reservations', () => {
      purchases++
      const alive = trips.find((t) => t.status !== 'CANCELLED')
      if (alive) return answer(alive)
      if (status?.state !== 'ADMITTED') return nothing(409)
      status = null
      trips.push(trip(40 + purchases, 'PAYMENT_PENDING'))
      return answer(trips.at(-1))
    }),
    http.get('/api/v1/reservations/me', () => answer(trips)),
    http.get('/api/v1/reservations/:id', ({ params }) => answer(trips.find((t) => t.id === Number(params.id)))),
    http.get('/api/v1/hotels/1/rooms', () => answer([{ id: 7, hotelId: 1, roomNumber: '101', roomType: 'DELUXE', capacity: 2, price: 80, features: null, status: 'AVAILABLE' }])),
  )
})

async function open(entry?: Entry) {
  if (entry) await updateEntry(email, sale.id, () => entry)
  const router = createMemoryRouter(
    [{ path: '/flash-sales/:id', element: <SalePage /> }, { path: '/my-bookings/:id', element: <p>The booking</p> }],
    { initialEntries: [`/flash-sales/${sale.id}`] },
  )
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}
const heading = (name: string | RegExp) => page.getByRole('heading', { name })
const alert = (text: string) => page.getByRole('alert').filter({ hasText: text })
const button = (name: string | RegExp) => page.getByRole('button', { name })

describe('the sale', () => {
  it.each([
    ['cannot be joined yet', 700, 900, 'This sale has not opened yet', false],
    ['has a waiting room shortly before it opens', 300, 900, 'The sale opens soon', true],
    ['is open', -60, 900, 'The sale is open, 2 rooms left', true],
    ['is over', -60, -1, 'This sale is over', false],
  ])('%s', async (_, start, end, title, joinable) => {
    sale.startsAt = serverTime(start).toISOString()
    sale.endsAt = serverTime(end).toISOString()
    await open()
    await expect.element(heading(title)).toBeVisible()
    expect(button('Join the queue').elements()).toHaveLength(joinable ? 1 : 0)
    expect(joins).toBe(0)
  })

  it('opens before the eyes of the customer', async () => {
    sale.startsAt = serverTime(2).toISOString()
    await open()
    await expect.element(heading('The sale opens soon')).toBeVisible()
    await expect.element(heading('The sale is open, 2 rooms left'), { timeout: 5000 }).toBeVisible()
  })
})

describe('the queue', () => {
  it('moves on until it is the turn', async () => {
    await open()
    await button('Join the queue').click()
    await expect.element(heading('You are in the queue')).toBeVisible()
    await expect.element(page.getByText('people ahead of you', { exact: true })).toBeVisible()
    status = { ...WAITING, ahead: 0 }
    await expect.element(heading('You are next'), { timeout: 3000 }).toBeVisible()
    status = ADMITTED
    await expect.element(heading("It's your turn!"), { timeout: 3000 }).toBeVisible()
    await expect.poll(() => page.getByRole('timer').element().textContent).toMatch(/1:(30|2\d)$/)
    expect(joins).toBe(1)
  })

  it('is found again with the saved ticket after a reload, without joining', async () => {
    status = WAITING
    await open({ ticket: 'mine' })
    await expect.element(heading('You are in the queue')).toBeVisible()
    expect(joins).toBe(0)
  })

  it.each([
    ['a turn that ran out', { ticket: 'mine', admitted: true }, 'Your time to buy is over'],
    ['a place that was lost', { ticket: 'mine' }, 'You lost your place in the queue'],
  ])('tells %s, and joins again only if asked to', async (_, entry, text) => {
    await open(entry)
    await expect.element(alert(text)).toBeVisible()
    expect(joins).toBe(0)
    await button('Join the queue again').click()
    await expect.element(heading('You are in the queue')).toBeVisible()
    expect(await readEntry(email, sale.id)).toEqual({ ticket: 'ticket-1', admitted: false })
  })

  it('ends with the sale', async () => {
    status = WAITING
    await open({ ticket: 'mine' })
    await expect.element(heading('You are in the queue')).toBeVisible()
    sale.endsAt = serverTime().toISOString() // the manager ends it
    status = null
    await expect.element(heading('This sale is over'), { timeout: 3000 }).toBeVisible()
  })

  it('keeps the place while there is no connection', async () => {
    status = WAITING
    await open({ ticket: 'mine' })
    await expect.element(heading('You are in the queue')).toBeVisible()
    server.use(http.get('/api/v1/flash-sales/:id/queue/:ticket', () => HttpResponse.error(), { once: true }))
    await expect.element(alert("We can't reach the server and keep trying."), { timeout: 3000 }).toBeVisible()
    await expect.poll(() => alert("We can't reach the server and keep trying.").elements(), { timeout: 3000 }).toHaveLength(0)
    await expect.element(heading('You are in the queue')).toBeVisible()
    expect(joins).toBe(0)
  })

  it('asks at once when the connection is back', async () => {
    status = WAITING
    server.use(http.get('/api/v1/flash-sales/:id/queue/:ticket', () => answer({ ticket: 'mine', pollAfterSeconds: 999, ...WAITING }), { once: true }))
    await open({ ticket: 'mine' })
    await expect.element(heading('You are in the queue')).toBeVisible()
    expect(polls).toBe(0)
    window.dispatchEvent(new Event('online'))
    await expect.poll(() => polls).toBe(1)
  })

  it('follows another tab that has joined again', async () => {
    await open({ ticket: 'old' })
    await expect.element(alert('You lost your place in the queue')).toBeVisible()
    await updateEntry(email, sale.id, () => ({ ticket: 'new' }))
    status = WAITING
    window.dispatchEvent(new Event('online'))
    await expect.element(heading('You are in the queue')).toBeVisible()
    expect(joins).toBe(0)
  })

  it('says so when the customer has a room already, bought on another device', async () => {
    trips = [trip(33, 'CONFIRMED')]
    server.use(http.post('/api/v1/flash-sales/:id/queue', () => nothing(409)))
    await open()
    await button('Join the queue').click()
    await expect.element(heading('You already have a room from this sale')).toBeVisible()
    await expect.element(page.getByRole('link', { name: 'See my booking' })).toHaveAttribute('href', '/my-bookings/33')
  })

  it('lets the customer join again after a payment that failed', async () => {
    trips = [trip(33, 'CANCELLED')]
    await open({ bookingId: 33 })
    await expect.element(alert('Your booking from this sale was cancelled')).toBeVisible()
    await button('Join the queue again').click()
    await expect.element(heading('You are in the queue')).toBeVisible()
  })

  it('explains that joining failed', async () => {
    server.use(http.post('/api/v1/flash-sales/:id/queue', () => nothing(503)))
    await open()
    await button('Join the queue').click()
    await expect.element(alert("We couldn't add you to the queue.")).toBeVisible()
    await expect.element(button('Join the queue')).toBeEnabled()
  })
})

describe('buying', () => {
  const pay = button('Confirm and pay $100')
  /** Carries the purchase out, but loses the answer. */
  const loseAnswer = (after: () => void = () => {}) =>
    server.use(
      http.post('/api/v1/flash-sales/:id/reservations', () => {
        purchases++
        status = null
        trips.push(trip(41, 'PAYMENT_PENDING'))
        after()
        return HttpResponse.error()
      }, { once: true }),
    )
  beforeEach(() => void (status = ADMITTED))

  it('leads to the booking', async () => {
    const router = await open({ ticket: 'mine' })
    await pay.click()
    await expect.element(page.getByText('The booking')).toBeVisible()
    expect(router.state.location.pathname).toBe('/my-bookings/41')
    expect(await readEntry(email, sale.id)).toEqual({ bookingId: 41 })
    expect(purchases).toBe(1)
  })

  it('finds the booking whose answer was lost', async () => {
    loseAnswer()
    const router = await open({ ticket: 'mine' })
    await pay.click()
    await expect.element(page.getByText('The booking'), { timeout: 4000 }).toBeVisible()
    expect(router.state.location.pathname).toBe('/my-bookings/41')
    expect(trips).toHaveLength(1)
  })

  it('finds it even if its payment was declined meanwhile, when the server only says that it is not your turn', async () => {
    loseAnswer(() => (trips = [trip(41, 'CANCELLED')]))
    const router = await open({ ticket: 'mine' })
    await pay.click()
    await expect.element(page.getByText('The booking'), { timeout: 4000 }).toBeVisible()
    expect(router.state.location.pathname).toBe('/my-bookings/41')
    expect(purchases).toBe(1) // found before sending it again
  })

  it('does not take an earlier, declined booking for the result', async () => {
    trips = [trip(33, 'CANCELLED')]
    await updateEntry(email, sale.id, () => ({ ticket: 'mine', attempt: { guests: 1, gateway: 'STRIPE', after: 33, createdAt: Date.now() } }))
    status = WAITING // not the turn anymore
    expect(await buy(email, { ...sale, opens: 0, closes: 1e9 }, undefined, [0, 0])).toMatchObject({ type: 'refused' })
    expect(await readEntry(email, sale.id)).toEqual({ ticket: 'mine' })
  })

  it('waits for an attempt that is still at work on the server', async () => {
    status = null
    setTimeout(() => trips.push(trip(41, 'PAYMENT_PENDING')), 100)
    await updateEntry(email, sale.id, () => ({ attempt: { guests: 1, gateway: 'STRIPE', after: 0, createdAt: Date.now() } }))
    expect(await buy(email, { ...sale, opens: 0, closes: 1e9 }, undefined, [50, 200])).toMatchObject({ type: 'booked', bookingId: 41 })
  })

  it('goes on after a reload', async () => {
    const router = await open({ ticket: 'mine', admitted: true, attempt: { guests: 2, gateway: 'PAYPAL', after: 0, createdAt: Date.now() } })
    await expect.element(page.getByText('The booking')).toBeVisible()
    expect(router.state.location.pathname).toBe('/my-bookings/41')
    expect(purchases).toBe(1)
  })

  it('does not buy with an order from long ago, when it is the turn once more', async () => {
    await open({ ticket: 'mine', attempt: { guests: 2, gateway: 'PAYPAL', after: 0, createdAt: Date.now() - 10 * 60_000 } })
    await expect.element(alert('Your booking was not made and you were not charged.'), { timeout: 10_000 }).toBeVisible()
    await expect.element(pay).toBeEnabled()
    expect(purchases).toBe(0)
  })

  it('sends one order however often it is clicked', async () => {
    await open({ ticket: 'mine' })
    await expect.element(pay).toBeVisible()
    const element = pay.element() as HTMLButtonElement
    element.click()
    element.click()
    await expect.element(page.getByText('The booking')).toBeVisible()
    expect(purchases).toBe(1)
  })

  it('leaves the form open if no room is free at the moment', async () => {
    server.use(http.post('/api/v1/flash-sales/:id/reservations', () => nothing(409), { once: true }))
    await open({ ticket: 'mine' })
    await pay.click()
    await expect.element(alert('Your booking was not made and you were not charged.')).toBeVisible()
    await pay.click()
    await expect.element(page.getByText('The booking')).toBeVisible()
  })

  it('tells that the turn was over when the order arrived', async () => {
    await open({ ticket: 'mine' })
    await expect.element(pay).toBeVisible()
    status = null
    await pay.click()
    await expect.element(alert('Your time to buy is over')).toBeVisible()
    expect(trips).toEqual([])
  })
})
