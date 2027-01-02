import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { beforeEach, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { server } from '../test/server.ts'
import type { MyReview } from './review.ts'
import { TripReview } from './TripReview.tsx'

const trip = { id: 5, customerId: 1, hotelId: 1, roomId: 7, checkIn: '2027-01-01', checkOut: '2027-01-02', guests: 2, totalAmount: 300, pointsUsed: 0, amountDue: 300, status: 'CHECKED_OUT', expiresAt: null } as const
const URL = '/api/v1/reservations/5/review'
const written = { rating: 4, comment: 'Quiet', createdAt: '2027-01-02T10:00:00Z', editedAt: null, reply: null, repliedAt: null, hiddenReason: null, version: 0 }

let current: MyReview
let sent: unknown[]
beforeEach(() => {
  sent = []
  current = { canWrite: true, writeUntil: '2027-04-02', deleted: false, review: null }
  server.use(http.get(URL, () => HttpResponse.json(current)))
})
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TripReview trip={trip} email="an@example.com" />
    </QueryClientProvider>,
  )
/** Answers a request with what it returns, and remembers the request. */
const on = (method: 'post' | 'put', answer: (body: { rating: number; comment: string }) => Response) =>
  server.use(
    http[method](URL, async ({ request }) => {
      const body = (await request.json()) as { rating: number; comment: string }
      sent.push(body)
      return answer(body)
    }),
  )
const conflict = () => HttpResponse.json({ message: 'whatever' }, { status: 409 })

it('is written with the keyboard alone, and sent only once it is complete', async () => {
  on('post', (body) => HttpResponse.json((current = { ...current, review: { ...written, ...body } })))
  await open()
  const send = page.getByRole('button', { name: 'Send review' })
  await send.click()
  await expect.element(page.getByText('Choose 1 to 5 stars.')).toBeVisible()
  await expect.element(page.getByText('Write a few words about your stay.')).toBeVisible()
  const group = page.getByRole('group', { name: 'Your rating' })
  await expect.element(group.getByRole('radio', { name: '1 star, Terrible' })).toHaveFocus()
  expect(sent).toEqual([])

  await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}')
  await expect.element(group.getByRole('radio', { name: '4 stars, Good' })).toBeChecked()
  await userEvent.keyboard('{Tab}Quiet')
  await userEvent.keyboard('{Tab}{Enter}')
  await expect.element(page.getByText('Thank you!', { exact: false })).toHaveFocus()
  await expect.element(page.getByRole('img', { name: 'Rated 4 out of 5' })).toBeVisible()
  expect(sent).toEqual([{ rating: 4, comment: 'Quiet' }])
})

it('notices that a review arrived although the answer got lost', async () => {
  on('post', (body) => {
    current = { ...current, review: { ...written, ...body } }
    return HttpResponse.error()
  })
  await open()
  await page.getByRole('radio', { name: '5 stars, Excellent' }).click()
  await page.getByLabelText('Your review').last().fill('Lovely\n<b>view</b>')
  await page.getByRole('button', { name: 'Send review' }).click()
  await expect.element(page.getByText('Thank you!', { exact: false })).toBeVisible()
  await expect.element(page.getByText('<b>view</b>', { exact: false })).toBeVisible()
  expect(sent).toHaveLength(1)
})

it('keeps what was typed when another tab was faster, and then replaces it only on request', async () => {
  current = { ...current, review: written }
  on('put', () => conflict())
  await open()
  await page.getByRole('button', { name: 'Edit review' }).click()
  await expect.element(page.getByRole('radio', { name: '4 stars, Good' })).toHaveFocus()
  const text = page.getByRole('textbox')
  await text.fill('From this tab')
  current = { ...current, review: { ...written, comment: 'From the other tab', version: 1 } }
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect.element(page.getByText('Save again to replace it', { exact: false })).toBeVisible()
  await expect.element(text).toHaveValue('From this tab')

  on('put', (body) => HttpResponse.json((current = { ...current, review: { ...written, ...body, version: 2 } })))
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect.element(page.getByText('Your review has been changed.')).toBeVisible()
  expect(sent).toEqual([0, 1].map((version) => ({ rating: 4, comment: 'From this tab', version })))
})

it('says that the hotel has replied while the guest was editing', async () => {
  current = { ...current, review: written }
  on('put', () => {
    current = { ...current, canWrite: false, review: { ...written, reply: 'Thank you', repliedAt: written.createdAt, version: 1 } }
    return conflict()
  })
  await open()
  await page.getByRole('button', { name: 'Edit review' }).click()
  await page.getByRole('textbox').fill('Changed')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect.element(page.getByText('The hotel has replied in the meantime', { exact: false })).toBeVisible()
  await expect.element(page.getByText('Thank you')).toBeVisible()
  await expect.element(page.getByRole('button', { name: 'Edit review' })).not.toBeInTheDocument()
})
