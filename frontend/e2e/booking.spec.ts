import type { APIRequestContext, Page, Route } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { addDays, serverToday } from '../src/lib/dates.ts'
import { expect, expectAccessible, PASSWORD, test as base } from './fixtures.ts'

interface Booking {
  id: number
  roomId: number
  status: string
  totalAmount: number
}
interface Room {
  id: number
  roomNumber: string
  roomType: string
  capacity: number
  price: number
}
/** A hotel of this test alone, so that tests can't take each other's rooms. */
interface Hotel {
  id: number
  name: string
  rooms: [Room, Room]
  setPrice: (price: number) => Promise<void>
}

const checkIn = addDays(serverToday(), 20)
const checkOut = addDays(checkIn, 3)
const STAY = `?checkIn=${checkIn}&checkOut=${checkOut}&guests=2`
const BOOKINGS = '**/api/v1/reservations'
const SETTLED = /Booking confirmed|Payment not completed/ // the simulated gateway declines some payments at random

const bookPath = (hotel: Hotel, room = 0) => `/hotels/${hotel.id}/rooms/${hotel.rooms[room as 0 | 1].id}/book${STAY}`
const payButton = (page: Page) => page.getByRole('button', { name: /^Confirm and pay/ })

async function tokenOf(request: APIRequestContext, email: string, password: string) {
  const response = await request.post('/api/v1/auth/login', { data: { email, password } })
  expect(response.ok()).toBe(true)
  return { Authorization: `Bearer ${((await response.json()) as { accessToken: string }).accessToken}` }
}

const test = base.extend<{ hotel: Hotel; bookings: () => Promise<Booking[]> }>({
  hotel: async ({ request }, use) => {
    const headers = await tokenOf(request, 'manager@hotel.com', 'password123')
    const call = async (method: string, path: string, data: object) => {
      const response = await request.fetch(`/api/v1/hotels${path}`, { method, headers, data })
      expect(response.ok()).toBe(true)
      return (await response.json()) as Room & { name: string }
    }
    const { id, name } = await call('POST', '', { name: `E2E ${randomUUID().slice(0, 8)}`, city: 'E2E Town', address: '1 Test Street', starRating: 1, amenityIds: [1] })
    const details = { roomType: 'DELUXE', capacity: 3, price: 100.1 }
    const rooms: [Room, Room] = [await call('POST', `/${id}/rooms`, { ...details, roomNumber: '101' }), await call('POST', `/${id}/rooms`, { ...details, roomNumber: '102' })]
    await use({
      id,
      name,
      rooms,
      setPrice: async (price) => void (await call('PUT', `/${id}/rooms/${rooms[0].id}`, { ...details, roomNumber: '101', price })),
    })
  },
  /** What the server has, whatever the page says. */
  bookings: async ({ request, customer }, use) => {
    const headers = await tokenOf(request, customer, PASSWORD)
    await use(async () => (await (await request.get('/api/v1/reservations/me', { headers })).json()) as Booking[])
  },
})

/** Carries out the request on the server but never tells the page. */
async function loseAnswer(route: Route) {
  await route.fetch()
  await route.abort('connectionreset')
}

test('books a room, waits for the payment and finds it in the list @both', async ({ page, hotel, bookings }) => {
  await page.goto(`/hotels/${hotel.id}${STAY}`)
  await page.getByRole('link', { name: 'Book Deluxe · Room 101' }).click()
  await expect(page.getByRole('heading', { name: 'Confirm your booking' })).toBeVisible()
  await expect(page.getByText('$300.30', { exact: true }).first()).toBeVisible()
  await expect(page.getByLabel('Guests')).toHaveValue('2')
  await page.getByLabel('Guests').selectOption('3')
  await page.getByText('PayPal').click()
  await expectAccessible(page)
  await payButton(page).click()

  await expect(page).toHaveURL(/\/my-bookings\/\d+$/)
  await expect(page.getByRole('heading', { name: SETTLED })).toBeVisible({ timeout: 15_000 })
  await expectAccessible(page)
  expect(await bookings()).toMatchObject([{ roomId: hotel.rooms[0].id, guests: 3, totalAmount: 300.3 }])

  await page.getByRole('link', { name: 'All my bookings' }).click()
  await expect(page.getByRole('link', { name: hotel.name })).toBeVisible()
  await expectAccessible(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.getByRole('link', { name: hotel.name }).click()
  await expect(page.getByText('Deluxe · Room 101')).toBeVisible()
})

test('asks a visitor to sign in, then goes on with the same room', async ({ page, customer, hotel }) => {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await page.goto(`/hotels/${hotel.id}${STAY}`)
  await page.getByRole('link', { name: 'Book Deluxe · Room 102' }).click()
  await page.getByLabel('Email').fill(customer)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(bookPath(hotel, 1))
  await expect(payButton(page)).toBeVisible()
})

test.describe('makes one booking', () => {
  let keys: (string | undefined)[]
  test.beforeEach(({ page }) => {
    keys = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/v1/reservations')) keys.push(r.headers()['idempotency-key'])
    })
  })

  test('for a double click', async ({ page, hotel, bookings }) => {
    await page.goto(bookPath(hotel))
    // Both clicks before React can disable the button: worse than any real double click.
    await payButton(page).evaluate((button: HTMLButtonElement) => {
      button.click()
      button.click()
    })
    await expect(page).toHaveURL(/\/my-bookings\/\d+$/)
    expect(keys).toHaveLength(1)
    expect(await bookings()).toHaveLength(1)
  })

  test('when the answer is lost after the server has booked', async ({ page, hotel, bookings }) => {
    await page.route(BOOKINGS, loseAnswer, { times: 1 })
    await page.goto(bookPath(hotel))
    await payButton(page).click()
    await expect(page).toHaveURL(/\/my-bookings\/\d+$/)
    expect(keys).toHaveLength(2)
    expect(new Set(keys).size).toBe(1)
    expect(await bookings()).toHaveLength(1)
  })

  test('when the page is reloaded before the answer', async ({ page, hotel, bookings }) => {
    let booked = false
    const holdAnswer = async (route: Route) => {
      await route.fetch()
      booked = true // and the page is left waiting
    }
    await page.route(BOOKINGS, holdAnswer, { times: 1 })
    await page.goto(bookPath(hotel))
    await payButton(page).click()
    await expect.poll(() => booked).toBe(true)
    await page.reload()
    await expect(page).toHaveURL(/\/my-bookings\/\d+$/)
    expect(keys).toHaveLength(2)
    expect(new Set(keys).size).toBe(1)
    expect(await bookings()).toHaveLength(1)
  })

  test('from two tabs at the same moment', async ({ page, context, hotel, bookings }) => {
    const other = await context.newPage()
    const tabs = [page, other]
    await Promise.all(tabs.map((tab) => tab.goto(bookPath(hotel))))
    await Promise.all(tabs.map((tab) => expect(payButton(tab)).toBeVisible()))
    await Promise.all(tabs.map((tab) => payButton(tab).click()))
    await Promise.all(tabs.map((tab) => expect(tab).toHaveURL(/\/my-bookings\/\d+$/)))
    expect(await bookings()).toHaveLength(1)
  })

  test('when the connection stays away and the customer moves on to another room', async ({ page, hotel, bookings }) => {
    await page.route(BOOKINGS, loseAnswer)
    await page.goto(bookPath(hotel))
    await payButton(page).click()
    await expect(page.getByRole('heading', { name: "We don't know yet if this booking went through" })).toBeVisible({ timeout: 10_000 })
    await expectAccessible(page)

    await page.goto(bookPath(hotel, 1))
    await expect(page.getByRole('button', { name: 'Finish this booking' })).toBeVisible()
    await expect(payButton(page)).toHaveCount(0)
    await page.goto('/my-bookings')
    await page.unroute(BOOKINGS)
    await page.getByRole('button', { name: 'Finish this booking' }).click()
    await expect(page).toHaveURL(/\/my-bookings\/\d+$/)
    expect(new Set(keys).size).toBe(1)
    expect(await bookings()).toMatchObject([{ roomId: hotel.rooms[0].id }])
    await page.goto('/my-bookings')
    await expect(page.getByRole('link', { name: hotel.name })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Finish this booking' })).toHaveCount(0)
  })
})

test('explains that the room was just booked by someone else, and leads to the others', async ({ page, request, hotel, bookings }) => {
  await page.goto(bookPath(hotel))
  await expect(payButton(page)).toBeVisible()
  const headers = await tokenOf(request, 'customer@hotel.com', 'password123')
  const data = { roomId: hotel.rooms[0].id, checkIn, checkOut, guests: 1, gateway: 'STRIPE' }
  // A declined payment would set the room free again.
  await expect(async () => {
    const { id } = (await (await request.post('/api/v1/reservations', { headers, data })).json()) as Booking
    const status = async () => ((await (await request.get(`/api/v1/reservations/${id}`, { headers })).json()) as Booking).status
    await expect.poll(status).not.toBe('PAYMENT_PENDING')
    expect(await status()).toBe('CONFIRMED')
  }).toPass({ timeout: 25_000, intervals: [100] })

  await payButton(page).click()
  await expect(page.getByRole('heading', { name: 'This room is no longer available' })).toBeVisible()
  await expectAccessible(page)
  expect(await bookings()).toEqual([])
  await page.getByRole('link', { name: 'Choose another room' }).click()
  await expect(page.getByRole('link', { name: 'Book Deluxe · Room 102' })).toBeVisible()
  await expect(page.getByText('Room 101')).toHaveCount(0)
})

test('asks again when the price has changed', async ({ page, hotel, bookings }) => {
  await page.goto(bookPath(hotel))
  await expect(payButton(page)).toBeVisible()
  await hotel.setPrice(120)
  await payButton(page).click()
  await expect(page.getByRole('alert')).toContainText('This stay now costs $360 instead of $300.30. Your booking was not made and you were not charged.')
  await expectAccessible(page)
  expect(await bookings()).toEqual([])
  await page.getByRole('button', { name: 'Accept and pay $360' }).click()
  await expect(page).toHaveURL(/\/my-bookings\/\d+$/)
  expect(await bookings()).toMatchObject([{ totalAmount: 360 }])
})

test('cancels a paid booking after asking, and the room is free again @both', async ({ page, hotel, bookings }) => {
  await expect(async () => {
    await page.goto(bookPath(hotel))
    await payButton(page).click()
    await expect(page.getByRole('heading', { name: SETTLED })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Booking confirmed' })).toBeVisible({ timeout: 100 })
  }).toPass({ timeout: 25_000, intervals: [100] })

  await page.getByRole('button', { name: 'Cancel booking' }).click()
  const dialog = page.getByRole('dialog', { name: 'Cancel this booking?' })
  await expect(dialog).toContainText('$300.30 will be refunded in full.')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Keep booking' }).click()
  expect((await bookings()).some(({ status }) => status === 'CONFIRMED')).toBe(true)

  await page.getByRole('button', { name: 'Cancel booking' }).click()
  await dialog.getByRole('button', { name: 'Yes, cancel it' }).click()
  await expect(page.getByRole('heading', { name: 'Booking cancelled' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Booking cancelled' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0)
  expect((await bookings()).every(({ status }) => status === 'CANCELLED')).toBe(true)
  await page.goto(`/hotels/${hotel.id}${STAY}`)
  await expect(page.getByRole('link', { name: 'Book Deluxe · Room 101' })).toBeVisible()
})
