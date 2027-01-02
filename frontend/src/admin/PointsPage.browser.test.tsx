import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { server } from '../test/server.ts'
import { Component as PointsPage } from './PointsPage.tsx'

const points = (balance: number) => ({ balance, tier: 'MEMBER', paidLately: 0, nextTier: 'SILVER', toNextTier: 1000, maxPercent: 50, tiers: [] })

it('sends an adjustment without an answer again with the same key, and only that one', async () => {
  let balance = 300
  let offline = true
  const calls: { key: string | null; body: unknown }[] = []
  server.use(
    http.get('/api/v1/admin/points', () => HttpResponse.json({ customerId: 9, fullName: 'Jane Guest', email: 'jane@example.com', points: points(balance) })),
    http.get('/api/v1/admin/points/9/history', () => HttpResponse.json({ content: [], next: null })),
    http.post('/api/v1/admin/points/9/adjustments', async ({ request }) => {
      calls.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() })
      if (offline) return HttpResponse.error()
      balance = 100
      return HttpResponse.json(points(balance))
    }),
  )
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={createMemoryRouter([{ path: '/', element: <PointsPage /> }], { initialEntries: ['/?email=jane@example.com'] })} />
    </QueryClientProvider>,
  )
  await page.getByLabelText('Take away').click()
  await page.getByLabelText('Points', { exact: true }).fill('500')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect.element(page.getByText('This customer has only 300 points.')).toBeVisible()
  await expect.element(page.getByText('Say why. The customer sees this.')).toBeVisible()
  expect(calls).toEqual([])

  await page.getByLabelText('Points', { exact: true }).fill('200')
  await page.getByLabelText('Reason').fill('Given by mistake')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect.element(page.getByText('it will not count twice', { exact: false }), { timeout: 5000 }).toBeVisible()
  await expect.element(page.getByLabelText('Reason')).toBeDisabled()
  offline = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect.element(page.getByText('200 points taken away. The balance is now 100.')).toBeVisible()
  expect(calls).toHaveLength(4)
  expect(new Set(calls.map(({ key }) => key)).size).toBe(1)
  expect(calls[0]?.body).toEqual({ points: -200, reason: 'Given by mistake' })
})
