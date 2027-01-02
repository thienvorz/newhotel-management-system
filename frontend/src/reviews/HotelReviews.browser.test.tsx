import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { server } from '../test/server.ts'
import { HotelReviews } from './HotelReviews.tsx'

const review = (id: number, comment = `Review ${id}`) => ({ id, guest: 'Jane C.', rating: 4, comment, createdAt: '2027-01-02T10:00:00Z', editedAt: null, reply: null, repliedAt: null })
const rating = (average: number | null, five: number) => ({ average, reviews: five, counts: [5, 4, 3, 2, 1].map((n) => ({ rating: n, reviews: n === 5 ? five : 0 })) })

function open(lists: Record<string, object>, summary: object) {
  server.use(
    http.get('/api/v1/hotels/1/reviews', ({ request }) => HttpResponse.json(lists[new URL(request.url).searchParams.get('before') ?? 'newest'])),
    http.get('/api/v1/hotels/1/rating', () => HttpResponse.json(summary)),
  )
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HotelReviews hotelId={1} />
    </QueryClientProvider>,
  )
}

it('goes on from the last review and moves the focus to the first new one', async () => {
  const attack = '<img src=x onerror="window.hacked=1">'
  await open({ newest: { content: [review(9, attack), review(7)], next: 7 }, 7: { content: [review(4)], next: null } }, rating(5, 3))
  await expect.element(page.getByText(attack)).toBeVisible()
  await expect.element(page.getByText('3 reviews')).toBeVisible()
  await page.getByRole('button', { name: 'Show more reviews' }).click()
  await expect.element(page.getByRole('listitem').filter({ hasText: 'Review 4' })).toHaveFocus()
  await expect.element(page.getByRole('button', { name: 'Show more reviews' })).not.toBeInTheDocument()
  expect('hacked' in window).toBe(false)
})

it('shows no zero when nobody has written anything', async () => {
  await open({ newest: { content: [], next: null } }, rating(null, 0))
  await expect.element(page.getByText('No reviews yet.', { exact: false })).toBeVisible()
  await expect.element(page.getByText('out of 5')).not.toBeInTheDocument()
})
