import type { APIRequestContext, Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { addDays } from '../src/lib/dates.ts'
import { expect, expectAccessible, PASSWORD, signIn, signOut, test as base, tokenOf } from './fixtures.ts'
import { sql, today } from './manager.ts'

const checkIn = addDays(today, 20)
const STAY = `?checkIn=${checkIn}&checkOut=${addDays(checkIn, 3)}&guests=2`

interface Hotel {
  id: number
  name: string
  room: number
}

/** Entries of the points ledger can't be deleted, so neither can the hotels they belong to: each test makes its own and leaves it. */
const test = base.extend<{ hotel: Hotel }>({
  hotel: async ({ request }, use) => {
    const headers = await tokenOf(request, 'manager@hotel.com', 'password123')
    const create = async (path: string, data: object) => {
      const response = await request.post(`/api/v1/hotels${path}`, { headers, data })
      expect(response.ok()).toBe(true)
      return (await response.json()) as { id: number }
    }
    const name = `E2E Points ${randomUUID().slice(0, 8)}`
    const { id } = await create('', { name, city: 'E2E Town', address: '1 Test Street', starRating: 1, amenityIds: [1] })
    const room = await create(`/${id}/rooms`, { roomNumber: '101', roomType: 'DELUXE', capacity: 2, price: 100.1 })
    await use({ id, name, room: room.id })
  },
})

async function give(request: APIRequestContext, email: string, points: number, reason = 'Welcome gift') {
  const headers = { ...(await tokenOf(request, 'admin@hotel.com', 'password123')), 'Idempotency-Key': randomUUID() }
  const { customerId } = (await (await request.get('/api/v1/admin/points', { headers, params: { email } })).json()) as { customerId: number }
  expect((await request.post(`/api/v1/admin/points/${customerId}/adjustments`, { headers, data: { points, reason } })).ok()).toBe(true)
}

/** Books with 10,000 points until the simulated gateway, which declines some payments at random, takes one. Declined ones return the points. */
async function bookWithPoints(page: Page, hotel: Hotel) {
  const confirmed = page.getByRole('heading', { name: 'Booking confirmed' })
  do {
    await page.goto(`/hotels/${hotel.id}/rooms/${hotel.room}/book${STAY}`)
    await page.getByLabel('Points to use').fill('10000')
    await page.getByRole('button', { name: 'Confirm and pay $200.30' }).click()
    // Never again before there is an outcome: the room would be taken, by this very booking.
    await expect(confirmed.or(page.getByRole('heading', { name: 'Payment not completed' }))).toBeVisible({ timeout: 15_000 })
  } while (!(await confirmed.isVisible()))
}

const balance = (page: Page) => page.getByRole('region', { name: 'Balance' })

test('pays partly with points and gets them back when cancelling @both', async ({ page, request, customer, hotel }) => {
  await page.goto('/points')
  await expect(page.getByText('Nothing yet.')).toBeVisible()
  await give(request, customer, 12_000)

  await page.goto(`/hotels/${hotel.id}/rooms/${hotel.room}/book${STAY}`)
  await page.getByRole('button', { name: 'Use 12,000' }).click()
  const stay = page.getByRole('region', { name: hotel.name })
  await expect(stay).toContainText('$300.30')
  await expect(stay).toContainText('−$120')
  await expect(stay).toContainText('$180.30')
  await expectAccessible(page)

  await bookWithPoints(page, hotel)
  await expect(page.getByText('10,000 (−$100)')).toBeVisible()
  await expectAccessible(page)
  await page.goto('/points')
  await expect(balance(page)).toContainText('2,000')
  await expectAccessible(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

  await page.getByRole('link', { name: /^Booking #/ }).first().click()
  await page.getByRole('button', { name: 'Cancel booking' }).click()
  await page.getByRole('button', { name: 'Yes, cancel it' }).click()
  await expect(page.getByRole('heading', { name: 'Booking cancelled' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Points' }).click()
  await expect(balance(page)).toContainText('12,000')
  await expect(page.getByText('Returned, the booking was cancelled').first()).toBeVisible()
})

test('earns points on the money paid when the hotel checks the guest out', async ({ page, request, customer, hotel }) => {
  await give(request, customer, 10_000)
  await bookWithPoints(page, hotel)
  const id = Number(/\d+$/.exec(page.url())?.[0])
  // The stay begins today instead of in 20 days, for which there is no API.
  await sql(`UPDATE reservations SET check_in = '${today}' WHERE id = ${id}`)
  const headers = await tokenOf(request, 'manager@hotel.com', 'password123')
  for (const step of ['check-in', 'check-out']) {
    expect((await request.post(`/api/v1/manager/hotels/${hotel.id}/reservations/${id}/${step}`, { headers })).ok()).toBe(true)
  }
  await page.goto('/points')
  await expect(balance(page)).toContainText('1,001') // 200.30 at 5 a dollar, rounded down
  await expect(balance(page)).toContainText('$799.70 more to reach Silver')
})

test('an admin finds a customer and corrects the balance, with a reason the customer can read', async ({ page, customer }) => {
  await signOut(page)
  await signIn(page, 'admin@hotel.com')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Points' }).click()
  await page.getByLabel("Customer's email").fill(customer)
  await page.getByRole('button', { name: 'Find' }).click()
  await page.getByLabel('Points', { exact: true }).fill('500')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Say why. The customer sees this.')).toBeVisible()
  await page.getByLabel('Reason').fill('Broken shower')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('500 points added. The balance is now 500.')).toBeVisible()
  await expect(page.getByText('(admin@hotel.com)')).toBeVisible()
  await expectAccessible(page)

  await signOut(page)
  await signIn(page, customer, PASSWORD)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await page.goto('/points')
  await expect(page.getByText('Broken shower')).toBeVisible()
  await expect(page.getByText('admin@hotel.com')).toHaveCount(0)
})
