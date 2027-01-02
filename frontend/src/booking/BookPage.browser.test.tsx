import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { addDays, firstCheckIn } from '../lib/dates.ts'
import { loadSession } from '../session/session.ts'
import { writeTokens } from '../session/store.ts'
import { server } from '../test/server.ts'
import { accessToken } from '../test/tokens.ts'
import { Component as BookPage } from './BookPage.tsx'
import { deleteIntent, readIntent } from './intents.ts'

const checkIn = addDays(firstCheckIn(), 5)
const email = 'an@example.com'
let balance: number
let sent: object[]

beforeEach(async () => {
  balance = 50_000
  sent = []
  await writeTokens({ accessToken: accessToken(1), refreshToken: 'r1' })
  await loadSession()
  server.use(
    http.get('/api/v1/hotels/1', () => HttpResponse.json({ id: 1, name: 'Old Quarter Hotel', address: null, city: 'Hanoi' })),
    http.get('/api/v1/hotels/1/rooms', () => HttpResponse.json([{ id: 7, roomNumber: '101', roomType: 'DELUXE', status: 'AVAILABLE', capacity: 2, price: 100.1 }])),
    http.get('/api/v1/me/points', () => HttpResponse.json({ balance, maxPercent: 50 })),
    http.post('/api/v1/reservations', async ({ request }) => {
      sent.push((await request.json()) as object)
      balance = 300 // used in another tab in the meantime
      return HttpResponse.json({ status: 422 }, { status: 422 })
    }),
  )
})
afterEach(async () => {
  const left = await readIntent(email)
  if (left) await deleteIntent(email, left.key)
})

async function open() {
  const router = createMemoryRouter([{ path: '/hotels/:id/rooms/:roomId/book', element: <BookPage /> }], {
    initialEntries: [`/hotels/1/rooms/7/book?checkIn=${checkIn}&checkOut=${addDays(checkIn, 3)}&guests=2`],
  })
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

it('shows price, points and what is left to pay, and sends nothing that can not work', async () => {
  await open()
  await page.getByRole('button', { name: 'Use 15,015' }).click()
  const stay = page.getByRole('region', { name: 'Old Quarter Hotel' })
  await expect.element(stay.getByText('$300.30')).toBeVisible()
  await expect.element(stay.getByText('15,015 points')).toBeVisible()
  await expect.element(stay.getByText('−$150.15')).toBeVisible()
  await expect.element(stay.getByText('Left to pay')).toBeVisible()
  await expect.element(stay.getByText('$150.15', { exact: true })).toBeVisible()

  await page.getByLabelText('Points to use (optional)').fill('15016')
  await page.getByRole('button', { name: 'Confirm and pay $300.30' }).click()
  await expect.element(page.getByText('Enter a whole number, at most 15,015.')).toBeVisible()
  await expect.element(page.getByLabelText('Points to use (optional)')).toHaveFocus()
  expect(sent).toEqual([])
})

it('explains a refusal with the points there are now', async () => {
  await open()
  await page.getByLabelText('Points to use (optional)').fill('1,000')
  await page.getByRole('button', { name: 'Confirm and pay $290.30' }).click()
  await expect.element(page.getByText('you have fewer points than you wanted to use', { exact: false })).toBeVisible()
  await expect.element(page.getByRole('button', { name: 'Use 300' })).toBeVisible()
  expect(sent).toMatchObject([{ expectedTotal: 300.3, points: 1000 }])
})

it('lets customers book when their points can not be loaded', async () => {
  server.use(http.get('/api/v1/me/points', () => new HttpResponse(null, { status: 500 })))
  await open()
  await expect.element(page.getByText("We couldn't load your points.", { exact: false })).toBeVisible()
  await expect.element(page.getByRole('button', { name: 'Confirm and pay $300.30' })).toBeEnabled()
})
