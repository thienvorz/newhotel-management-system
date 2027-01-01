import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { loadSession } from '../session/session.ts'
import { writeTokens } from '../session/store.ts'
import { server } from '../test/server.ts'
import { accessToken } from '../test/tokens.ts'
import { Component as TripPage } from './TripPage.tsx'

const trip = { id: 5, customerId: 1, hotelId: 1, roomId: 7, checkIn: '2099-05-01', checkOut: '2099-05-04', guests: 2, totalAmount: 300 }
const pending = { ...trip, status: 'PAYMENT_PENDING', expiresAt: '2030-01-01T10:15:00Z' }
const confirmed = { ...trip, status: 'CONFIRMED', expiresAt: null }

let current: object
beforeEach(async () => {
  await writeTokens({ accessToken: accessToken(1), refreshToken: 'r1' })
  await loadSession()
  server.use(
    http.get('/api/v1/reservations/5', () => HttpResponse.json(current)),
    http.get('/api/v1/hotels/1', () => HttpResponse.json({ id: 1, name: 'Old Quarter Hotel', address: null, city: 'Hanoi' })),
    http.get('/api/v1/hotels/1/rooms', () => HttpResponse.json([{ id: 7, roomNumber: '101', roomType: 'DELUXE', status: 'MAINTENANCE', price: 100 }])),
  )
})

async function open() {
  const router = createMemoryRouter([{ path: '/my-bookings/:id', element: <TripPage /> }], { initialEntries: ['/my-bookings/5'] })
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

it('waits for the payment and shows when it is declined', async () => {
  current = pending
  await open()
  await expect.element(page.getByRole('heading', { name: 'Waiting for your payment…' })).toBeVisible()
  await expect.element(page.getByText('Deluxe · Room 101')).toBeVisible() // also if the room is out of use by now
  current = { ...pending, status: 'CANCELLED' }
  await expect.element(page.getByRole('heading', { name: 'Payment not completed' }), { timeout: 3000 }).toBeVisible()
  await expect.element(page.getByRole('link', { name: 'Book again' })).toHaveAttribute('href', '/hotels/1/rooms/7/book?checkIn=2099-05-01&checkOut=2099-05-04&guests=2')
  await expect.element(page.getByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument()
})

it('cancels only after a second yes, and notices a cancellation whose answer was lost', async () => {
  current = confirmed
  let calls = 0
  server.use(
    http.post('/api/v1/reservations/5/cancel', () => {
      calls++
      current = { ...confirmed, status: 'CANCELLED' }
      return HttpResponse.error()
    }),
  )
  await open()
  await page.getByRole('button', { name: 'Cancel booking' }).click()
  await page.getByRole('button', { name: 'Keep booking' }).click()
  expect(calls).toBe(0)
  await page.getByRole('button', { name: 'Cancel booking' }).click()
  await page.getByRole('button', { name: 'Yes, cancel it' }).click()
  await expect.element(page.getByRole('heading', { name: 'Booking cancelled' })).toBeVisible()
  await expect.element(page.getByText('$300 will be refunded in full.')).toBeVisible()
  expect(calls).toBe(1)
})

it('keeps the booking and says why if it can not be cancelled anymore', async () => {
  current = confirmed
  server.use(http.post('/api/v1/reservations/5/cancel', () => HttpResponse.json({ status: 409 }, { status: 409 })))
  await open()
  await page.getByRole('button', { name: 'Cancel booking' }).click()
  await page.getByRole('button', { name: 'Yes, cancel it' }).click()
  await expect.element(page.getByRole('alert')).toHaveTextContent('This booking can no longer be cancelled.')
  await expect.element(page.getByRole('heading', { name: 'Booking confirmed' })).toBeVisible()
})
