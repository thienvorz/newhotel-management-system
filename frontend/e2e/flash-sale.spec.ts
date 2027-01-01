import type { APIRequestContext, Page, Route } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { addDays, serverToday } from '../src/lib/dates.ts'
import { expect, expectAccessible, loseAnswer, PASSWORD, test as base, tokenOf } from './fixtures.ts'

interface Booking {
  id: number
  status: string
  guests: number
  totalAmount: number
}
interface Sale {
  id: number
  name: string
  path: string
  end: () => Promise<void>
}
type Headers = Record<string, string>

const checkIn = addDays(serverToday(), 20)
const checkOut = addDays(checkIn, 2)
const BUY = '**/api/v1/flash-sales/*/reservations'
const ASK = '**/api/v1/flash-sales/*/queue/*'

const test = base.extend<{
  /** Puts the rooms of a new hotel on sale, through the manager's API. Opens in two seconds unless told otherwise. */
  newSale: (rooms: number, startsIn?: number) => Promise<Sale>
  /** What the server has, whatever the page says. */
  bookings: () => Promise<Booking[]>
  /** How often the page has joined the queue. */
  joins: () => number
}>({
  newSale: async ({ request }, use) => {
    const headers = await tokenOf(request, 'manager@hotel.com', 'password123')
    const create = async (path: string, data: object) => {
      const response = await request.post(`/api/v1${path}`, { headers, data })
      expect(response.ok()).toBe(true)
      return (await response.json()) as { id: number }
    }
    const ends: (() => Promise<void>)[] = []
    await use(async (rooms, startsIn = 2) => {
      const name = `Sale ${randomUUID().slice(0, 8)}`
      const hotel = await create('/hotels', { name: `E2E ${name}`, city: 'E2E Town', starRating: 1, amenityIds: [1] })
      const roomIds = []
      for (let i = 1; i <= rooms; i++) {
        roomIds.push((await create(`/hotels/${hotel.id}/rooms`, { roomNumber: String(i), roomType: 'DELUXE', capacity: 2, price: 100 })).id)
      }
      const at = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString()
      const sales = `/manager/hotels/${hotel.id}/flash-sales`
      const { id } = await create(sales, { name, roomIds, checkIn, checkOut, price: 60.5, startsAt: at(startsIn), endsAt: at(startsIn + 900) })
      const end = async () => expect((await request.delete(`/api/v1${sales}/${id}`, { headers })).ok()).toBe(true)
      ends.push(end)
      return { id, name, path: `/flash-sales/${id}`, end }
    })
    for (const end of ends) await end() // or it would fill the list of the tests to come
  },
  bookings: async ({ request, customer }, use) => {
    const headers = await tokenOf(request, customer, PASSWORD)
    await use(async () => (await (await request.get('/api/v1/reservations/me', { headers })).json()) as Booking[])
  },
  joins: async ({ context }, use) => {
    let count = 0
    context.on('request', (r) => void (r.method() === 'POST' && r.url().endsWith('/queue') && count++))
    await use(() => count)
  },
})

/** Another customer, who uses the API directly. */
async function newRival(request: APIRequestContext, sale: Sale) {
  const email = `rival-${randomUUID()}@example.com`
  expect((await request.post('/api/v1/auth/register', { data: { email, password: PASSWORD, fullName: 'Rival' } })).ok()).toBe(true)
  const headers: Headers = await tokenOf(request, email, PASSWORD)
  const join = async () => {
    const response = await request.post(`/api/v1${sale.path}/queue`, { headers })
    expect(response.ok()).toBe(true)
    return ((await response.json()) as { ticket: string }).ticket
  }
  return {
    join,
    waitForTurn: async () => {
      const ticket = await join()
      await expect.poll(async () => ((await (await request.get(`/api/v1${sale.path}/queue/${ticket}`)).json()) as { state?: string }).state, { timeout: 10_000 }).toBe('ADMITTED')
    },
    /** Takes a room and gives it back, so that the next in the queue is let in. */
    buyAndCancel: async () => {
      const bought = await request.post(`/api/v1${sale.path}/reservations`, { headers, data: { guests: 1, gateway: 'STRIPE' } })
      const { id } = (await bought.json()) as Booking
      await request.post(`/api/v1/reservations/${id}/cancel`, { headers }) // refused if the payment was declined already
    },
  }
}

const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name })
const joinButton = (page: Page) => page.getByRole('button', { name: 'Join the queue' })
const payButton = (page: Page) => page.getByRole('button', { name: 'Confirm and pay $121' })

async function waitForTurn(page: Page, sale: Sale) {
  await page.goto(sale.path)
  await joinButton(page).click()
  await expect(payButton(page)).toBeVisible({ timeout: 15_000 })
}
const expectBooking = (page: Page) => expect(page).toHaveURL(/\/my-bookings\/\d+$/, { timeout: 10_000 })

test('leads from the list through the waiting room and the queue to a booking @both', async ({ page, customer, newSale, bookings, joins }) => {
  expect(customer).toBeTruthy()
  const sale = await newSale(2, 8)
  await page.goto('/')
  await page.getByRole('link', { name: 'Flash sales' }).click()
  await expect(heading(page, 'Coming up')).toBeVisible()
  await expect(page.getByRole('link', { name: sale.name })).toBeVisible()
  await expectAccessible(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.getByRole('link', { name: sale.name }).click()
  await joinButton(page).click()
  await expect(heading(page, 'You are in the waiting room')).toBeVisible()
  await expectAccessible(page)

  await expect(heading(page, "It's your turn!")).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('timer')).toContainText(/1:\d\d/)
  await page.getByLabel('Guests').selectOption('2')
  await page.getByText('PayPal').click()
  await expectAccessible(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await payButton(page).click()

  await expectBooking(page)
  await expect(heading(page, /Booking confirmed|Payment not completed/)).toBeVisible({ timeout: 15_000 })
  expect(await bookings()).toMatchObject([{ guests: 2, totalAmount: 121 }])
  expect(joins()).toBe(1)

  // Whoever has paid can't have a second one; whoever has not may try again.
  const [booking] = await bookings()
  await page.goto(sale.path)
  await expect(booking?.status === 'CONFIRMED' ? heading(page, 'You already have a room from this sale') : page.getByRole('button', { name: 'Join the queue again' })).toBeVisible()
  await expectAccessible(page)
})

test('asks a visitor to sign in, and comes back to the sale', async ({ page, customer, newSale }) => {
  const sale = await newSale(1, 60)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await page.goto(sale.path)
  await page.getByRole('link', { name: 'Sign in to take part' }).click()
  await page.getByLabel('Email').fill(customer)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(sale.path)
  await expect(joinButton(page)).toBeVisible()
})

test.describe('keeps the place', () => {
  test('after reloading, in other tabs, and with a wrong clock', async ({ page, context, customer, request, newSale, joins }) => {
    expect(customer).toBeTruthy()
    const sale = await newSale(1)
    const [first, behind] = [await newRival(request, sale), await newRival(request, sale)]
    await first.waitForTurn()

    await context.addInitScript(() => {
      const real = Date.now
      Date.now = () => real() + 3 * 3_600_000
    })
    await page.goto(sale.path)
    await joinButton(page).click()
    await expect(heading(page, 'You are next')).toBeVisible()
    await behind.join()

    await page.reload()
    await expect(heading(page, 'You are next')).toBeVisible()
    const other = await context.newPage()
    await other.goto(sale.path)
    await expect(heading(other, 'You are next')).toBeVisible()
    await expectAccessible(other)
    await page.close()
    await first.buyAndCancel()
    await expect(heading(other, "It's your turn!")).toBeVisible({ timeout: 10_000 })
    await expect(other.getByRole('timer')).toContainText(/(1:\d\d|2:00)/)
    expect(joins()).toBe(1)
  })

  test('through a short loss of the connection', async ({ page, customer, request, newSale, joins }) => {
    expect(customer).toBeTruthy()
    const sale = await newSale(1)
    const first = await newRival(request, sale)
    await first.waitForTurn()
    await page.goto(sale.path)
    await joinButton(page).click()
    await expect(heading(page, 'You are next')).toBeVisible()

    await page.context().setOffline(true)
    await expect(page.getByRole('alert')).toContainText("We can't reach the server and keep trying.", { timeout: 10_000 })
    await expectAccessible(page)
    await first.buyAndCancel() // the turn comes while the customer is offline
    await page.waitForTimeout(3_000)
    await page.context().setOffline(false)
    await expect(heading(page, "It's your turn!")).toBeVisible({ timeout: 10_000 })
    expect(joins()).toBe(1)
  })
})

test('tells who was away for 45 seconds when their turn came, and joins again only if asked to', async ({ page, customer, request, newSale, joins }) => {
  test.setTimeout(100_000)
  expect(customer).toBeTruthy()
  const sale = await newSale(1)
  const first = await newRival(request, sale)
  await first.waitForTurn()
  await page.goto(sale.path)
  await joinButton(page).click()
  await expect(heading(page, 'You are next')).toBeVisible()

  await page.route(ASK, (route) => route.abort())
  await page.waitForTimeout(47_000)
  await first.buyAndCancel()
  await page.waitForTimeout(1_500) // the server lets people in twice a second
  await page.unroute(ASK)
  await expect(page.getByRole('alert')).toContainText('You lost your place in the queue', { timeout: 10_000 })
  await expectAccessible(page)
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('You lost your place in the queue')
  expect(joins()).toBe(1)
  await page.getByRole('button', { name: 'Join the queue again' }).click()
  await expect(payButton(page)).toBeVisible({ timeout: 10_000 })
  expect(joins()).toBe(2)
})

test('tells everyone in the queue when the sale is ended', async ({ page, customer, request, newSale }) => {
  expect(customer).toBeTruthy()
  const sale = await newSale(1)
  await (await newRival(request, sale)).waitForTurn()
  await page.goto(sale.path)
  await joinButton(page).click()
  await expect(heading(page, 'You are next')).toBeVisible()
  await sale.end()
  await expect(heading(page, 'This sale is over')).toBeVisible({ timeout: 10_000 })
  await expectAccessible(page)
})

test.describe('buys one room', () => {
  test('for a double click whose answer is lost', async ({ page, customer, newSale, bookings }) => {
    expect(customer).toBeTruthy()
    await waitForTurn(page, await newSale(3))
    await page.route(BUY, loseAnswer, { times: 1 })
    await payButton(page).evaluate((button: HTMLButtonElement) => {
      button.click()
      button.click()
    })
    await expectBooking(page)
    expect(await bookings()).toHaveLength(1)
  })

  test('from two tabs at the same moment', async ({ page, context, customer, newSale, bookings }) => {
    expect(customer).toBeTruthy()
    const sale = await newSale(3)
    await waitForTurn(page, sale)
    const other = await context.newPage()
    await other.goto(sale.path)
    await expect(payButton(other)).toBeVisible()
    await Promise.all([page, other].map((tab) => payButton(tab).click()))
    await Promise.all([page, other].map(expectBooking))
    expect(other.url()).toBe(page.url())
    expect(await bookings()).toHaveLength(1)
  })

  test('when the page is reloaded before the answer', async ({ page, customer, newSale, bookings }) => {
    expect(customer).toBeTruthy()
    await waitForTurn(page, await newSale(3))
    let bought = false
    const holdAnswer = async (route: Route) => {
      await route.fetch()
      bought = true // and the page is left waiting
    }
    await page.route(BUY, holdAnswer, { times: 1 })
    await payButton(page).click()
    await expect.poll(() => bought).toBe(true)
    await page.reload()
    await expectBooking(page)
    expect(await bookings()).toHaveLength(1)
  })

  test('and finds it when it was cancelled before the lost answer could be asked for again', async ({ page, request, customer, newSale, bookings }) => {
    const sale = await newSale(3)
    await waitForTurn(page, sale)
    const headers = await tokenOf(request, customer, PASSWORD)
    let sent = 0
    await page.route(BUY, async (route) => {
      sent++
      const { id } = (await (await route.fetch()).json()) as Booking
      // Stands for a declined payment, which happens only now and then: the booking is not alive anymore.
      await request.post(`/api/v1/reservations/${id}/cancel`, { headers })
      await route.abort('connectionreset')
    })
    await payButton(page).click()
    await expectBooking(page)
    await expect(heading(page, /Payment not completed|Booking cancelled/)).toBeVisible()
    expect(sent).toBe(1)
    expect(await bookings()).toHaveLength(1)

    // Not "Book again": the room is back on sale, and can't be booked any other way.
    if (await heading(page, 'Payment not completed').isVisible()) {
      await expect(page.getByRole('link', { name: 'Book again' })).toHaveCount(0)
      await page.getByRole('link', { name: 'Back to the flash sale' }).click()
      await expect(page).toHaveURL(sale.path)
      await expect(page.getByRole('alert')).toContainText('Your booking from this sale was cancelled')
    }
  })
})
