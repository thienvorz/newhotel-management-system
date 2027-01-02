import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { server } from '../test/server.ts'
import { Component as SearchPage } from './SearchPage.tsx'

interface Call {
  page: number
  body: Record<string, unknown>
}
let calls: Call[]
/** Answers wait here until the test lets them go. */
let gate: Promise<void> | undefined
let release = () => {}
function holdAnswers() {
  gate = new Promise((resolve) => (release = resolve))
}

const PAGES = 3
beforeEach(async () => {
  await page.viewport(1280, 900)
  calls = []
  gate = undefined
  server.use(
    http.post('/api/v1/hotels/search', async ({ request }) => {
      const url = new URL(request.url)
      const number = Number(url.searchParams.get('page'))
      const call: Call = { page: number, body: (await request.json()) as Call['body'] }
      if (url.searchParams.get('size') !== '50') calls.push(call)
      await gate
      const hotel = {
        id: number + 1, name: `Hotel page ${number + 1}`, description: null, city: 'Huế', address: null,
        starRating: 4, guestRating: 4.6, reviews: 12, coverPhoto: null, amenityIds: [1], fromPrice: 50, availableRooms: 2,
      }
      return HttpResponse.json({ content: [hotel], page: number, size: 12, totalElements: 30, totalPages: PAGES, last: number + 1 >= PAGES })
    }),
  )
})

afterEach(() => release())

async function open(address: string) {
  const router = createMemoryRouter([{ path: '/hotels', element: <SearchPage /> }], { initialEntries: [address] })
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

it('loads the next page before it is asked for', async () => {
  await open('/hotels')
  await expect.poll(() => calls.map((c) => c.page)).toEqual([0, 1])

  holdAnswers()
  await page.getByRole('link', { name: 'Next' }).click()
  await expect.element(page.getByText('Hotel page 2')).toBeVisible()
  await expect.poll(() => calls.map((c) => c.page)).toEqual([0, 1, 2])
})

it('does not look past the last page', async () => {
  await open('/hotels?page=3')
  await expect.element(page.getByText('Hotel page 3')).toBeVisible()
  expect(calls.map((c) => c.page)).toEqual([2])
})

it('keeps the filters in the address and goes back to the first page', async () => {
  const router = await open('/hotels?city=Huế&page=2')
  await page.getByRole('checkbox', { name: 'Pool' }).click()
  await expect.poll(() => Object.fromEntries(new URLSearchParams(router.state.location.search))).toEqual({ city: 'Huế', amenities: '2' })
  await expect.poll(() => calls.some((c) => c.page === 0 && String(c.body.amenityIds) === '2')).toBe(true)
  await router.navigate(-1)
  await expect.element(page.getByRole('checkbox', { name: 'Pool' })).not.toBeChecked()
})

it('searches once for a price typed digit by digit', async () => {
  const router = await open('/hotels')
  await expect.poll(() => calls.length).toBe(2)
  await userEvent.type(page.getByRole('complementary').getByLabelText('Max'), '150')
  await expect.poll(() => router.state.location.search).toBe('?maxPrice=150')
  await expect.poll(() => calls.length).toBe(4)
  expect(calls.slice(2).map((c) => c.body.maxPrice)).toEqual([150, 150])
})

it('abandons requests whose filters are gone', async () => {
  holdAnswers()
  const sent = vi.spyOn(window, 'fetch') // the mocked server is not told about aborts
  await open('/hotels')
  await expect.poll(() => calls.length).toBe(1)
  await page.getByLabelText('Hotel class').selectOptions('5')
  await expect.poll(() => calls.length).toBe(2)
  const searches = () => sent.mock.calls.map(([r]) => r as Request).filter((r) => r.url.includes('size=12'))
  await expect.poll(() => searches().map((r) => r.signal.aborted)).toEqual([true, false])
  sent.mockRestore()
})

it('offers to try again after a failure', async () => {
  server.use(http.post('/api/v1/hotels/search', () => HttpResponse.error(), { once: false }))
  await open('/hotels')
  await expect.element(page.getByText("We couldn't load the results")).toBeVisible()
  server.resetHandlers()
  server.use(http.post('/api/v1/hotels/search', () => HttpResponse.json({ content: [], page: 0, size: 12, totalElements: 0, totalPages: 0, last: true })))
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect.element(page.getByText('No hotels match your search')).toBeVisible()
})

it('shows a filter as chosen at once, and keeps both of two quick clicks', async () => {
  const router = await open('/hotels')
  await expect.element(page.getByText('Hotel page 1')).toBeVisible()
  const pool = page.getByRole('checkbox', { name: 'Pool' }).element() as HTMLInputElement
  const gym = page.getByRole('checkbox', { name: 'Gym' }).element() as HTMLInputElement
  pool.click()
  expect(pool.checked).toBe(true)
  gym.click()
  expect([pool.checked, gym.checked]).toEqual([true, true])
  await expect.poll(() => new URLSearchParams(router.state.location.search).get('amenities')).toBe('2,3')
  await router.navigate('/hotels')
  await expect.poll(() => [pool.checked, gym.checked]).toEqual([false, false])
})
