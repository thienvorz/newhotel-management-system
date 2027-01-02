import type { APIRequestContext, Page } from '@playwright/test'
import { expect, expectAccessible, loseAnswer, signIn, signOut, tokenOf } from './fixtures.ts'
import { addBooking, quote, sql, test, type Hotel } from './manager.ts'

const idOf = (email: string) => sql(`SELECT id FROM users WHERE email = ${quote(email)}`)
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

/** Stays that ended yesterday, of the seeded customer. All at once, as each call of sql() takes a second. */
const addStays = async (hotel: Hotel, count: number) =>
  (
    await sql(`INSERT INTO reservations (customer_id, hotel_id, room_id, check_in, check_out, guests, total_amount, status)
      SELECT 3, ${hotel.id}, ${hotel.rooms[0]!.id}, current_date - 3, current_date - 1, 2, 300, 'CHECKED_OUT' FROM generate_series(1, ${count}) RETURNING id`)
  )
    .split(/\s+/)
    .map(Number)

/** Reviews through the API, one after the other. */
async function review(request: APIRequestContext, hotel: Hotel, ...reviews: [rating: number, comment: string][]) {
  const headers = await tokenOf(request, 'customer@hotel.com', 'password123')
  const stays = await addStays(hotel, reviews.length)
  for (const [i, [rating, comment]] of reviews.entries()) {
    const response = await request.post(`/api/v1/reservations/${stays[i]}/review`, { headers, data: { rating, comment } })
    expect(response.ok()).toBe(true)
  }
  return stays
}

async function signInAsGuest(page: Page) {
  await signIn(page, 'customer@hotel.com')
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
}

const guestReviews = (page: Page) => page.getByRole('region', { name: 'Guest reviews' }).getByRole('article')

test('a guest reviews a stay with the keyboard and finds the review on the page of the hotel', async ({ customer, page, hotel }) => {
  const guest = await idOf(customer)
  const stay = await addBooking(hotel, 'CHECKED_OUT', -3, -1, 0, guest)
  const coming = await addBooking(hotel, 'CONFIRMED', 5, 6, 0, guest)
  await sql(`UPDATE users SET full_name = 'Jane Mary Guest' WHERE id = ${guest}`)
  await page.goto(`/my-bookings/${coming}`)
  await expect(page.getByRole('heading', { name: 'Booking confirmed' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'How was your stay?' })).toBeHidden()

  // Remembered by the page as not reviewed yet, which must not last.
  await page.goto(`/my-bookings/${stay}`)
  await page.getByRole('link', { name: hotel.name }).click()
  await expect(page.getByText('No reviews yet', { exact: true })).toBeVisible()
  await page.goBack()

  const mine = page.getByRole('region', { name: 'How was your stay?' })
  await mine.getByRole('radio', { name: '1 star, Terrible' }).focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await expectAccessible(page)
  await mine.getByLabel('Your review').fill('Great view.\n<img src=x onerror="window.hacked=1">')
  await page.route('**/review', (route) => (route.request().method() === 'POST' ? loseAnswer(route) : route.continue()))
  await mine.getByRole('button', { name: 'Send review' }).click()
  await expect(page.getByText('Thank you!')).toBeFocused()

  await page.getByRole('link', { name: hotel.name }).click()
  await expect(guestReviews(page)).toContainText('Jane G.')
  await expect(guestReviews(page)).toContainText('<img src=x onerror="window.hacked=1">')
  await expect(page.getByRole('region', { name: 'Guest reviews' }).getByText('4.0')).toBeVisible()
  await expect(page.getByText('3-star hotel')).toBeVisible() // the class of the hotel is something else
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false)
  await expectAccessible(page)
})

test('a manager answers what the guest wrote last, not what was there before', async ({ asManager: { page }, hotel, request }) => {
  const [stay] = await review(request, hotel, [2, 'Loud'])
  await page.goto(`/manage/hotels/${hotel.id}/reviews`)
  await expect(page.getByRole('article')).toContainText('Jane Customer')
  await expect(page.getByRole('button', { name: /^Hide/ })).toBeHidden()
  await page.getByRole('button', { name: /^Reply to/ }).click()
  await page.getByRole('textbox', { name: 'Your reply' }).fill('Come again!')
  await expectAccessible(page)

  const headers = await tokenOf(request, 'customer@hotel.com', 'password123')
  const change = (comment: string, version: number) => request.put(`/api/v1/reservations/${stay}/review`, { headers, data: { rating: 5, comment, version } })
  expect((await change('Lovely after all', 0)).ok()).toBe(true)
  await page.getByRole('button', { name: 'Save reply' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('has changed since you opened it')).toBeVisible()
  await expect(dialog.getByText('Lovely after all')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save reply' }).click()
  await expect(page.getByText('Your reply has been saved.')).toBeFocused()
  expect((await change('Too late', 2)).status()).toBe(409)

  await page.getByRole('button', { name: /^Edit reply/ }).click()
  await page.getByRole('textbox', { name: 'Your reply' }).fill('Do come again!')
  await page.getByRole('button', { name: 'Save reply' }).click()
  await expect(page.getByText('Do come again!')).toBeVisible()
  await expectAccessible(page)
  await signOut(page)
  await page.goto(`/hotels/${hotel.id}`)
  await expect(guestReviews(page)).toContainText('Lovely after all')
  await expect(guestReviews(page)).toContainText('Do come again!')
})

test('an admin hides a review and shows it again', async ({ page, hotel, request }) => {
  const [, stay] = await review(request, hotel, [5, 'Fine'], [1, 'Insulting'])
  await signIn(page, 'admin@hotel.com')
  await expect(page).toHaveURL('/admin')
  await page.goto(`/manage/hotels/${hotel.id}/reviews`)
  await expect(page.getByText('3.0')).toBeVisible()
  await page.getByRole('button', { name: `Hide the review by Jane Customer, booking ${stay}` }).click()
  await page.getByRole('button', { name: 'Hide review' }).click()
  await expect(page.getByLabel('Reason')).toHaveAccessibleDescription(/Give a reason/)
  await expectAccessible(page)
  await page.getByLabel('Reason').fill('Insults staff')
  await page.getByRole('button', { name: 'Hide review' }).click()
  await expect(page.getByText('The review is hidden from guests')).toBeFocused()
  await expect(page.getByText('5.0')).toBeVisible()
  await expect(page.getByRole('article').first()).toContainText('Reason: Insults staff')
  await expectAccessible(page)

  await page.goto(`/hotels/${hotel.id}`)
  await expect(guestReviews(page)).toHaveText(/Fine/)
  await page.goBack()
  await page.getByRole('button', { name: /^Show again/ }).click()
  await expect(page.getByText('Guests can see the review again')).toBeVisible()
  await expect(page.getByText('3.0')).toBeVisible()
  await signOut(page)

  await signInAsGuest(page)
  await page.goto(`/my-bookings/${stay}`)
  await page.getByRole('button', { name: 'Delete review' }).click()
  await page.getByRole('button', { name: 'Yes, delete it' }).click()
  await expect(page.getByText('You deleted your review. A stay can be reviewed only once.')).toBeVisible()
})

test('reads on without repeating or missing a review, whatever is written meanwhile', async ({ page, hotel, request }) => {
  await review(request, hotel, ...Array.from({ length: 12 }, (_, i): [number, string] => [4, `No. ${i + 1}.`]))
  await page.goto(`/hotels/${hotel.id}`)
  const shown = guestReviews(page)
  await expect(shown).toHaveCount(10)
  await review(request, hotel, [1, 'New'])
  await page.getByRole('button', { name: 'Show more reviews' }).click()
  await expect(shown).toHaveCount(12)
  for (let i = 1; i <= 12; i++) await expect(shown.nth(12 - i)).toContainText(`No. ${i}.`)
  await expect(page.getByRole('button', { name: 'Show more reviews' })).toBeHidden()
})

test('the search shows, filters and sorts by what guests think', async ({ page, hotel, request, name }) => {
  const headers = await tokenOf(request, 'manager@hotel.com', 'password123')
  const unrated = (await (await request.post('/api/v1/hotels', { headers, data: { name: `${name} New`, city: name, starRating: 5 } })).json()) as { id: number }
  await request.post(`/api/v1/hotels/${unrated.id}/rooms`, { headers, data: { roomNumber: '1', roomType: 'DELUXE', capacity: 2, price: 100 } })
  await sql(`UPDATE hotels SET city = ${quote(name)} WHERE id = ${hotel.id}`)
  await review(request, hotel, [5, 'Fine'])

  const hotels = page.getByRole('article')
  await page.goto(`/hotels?city=${encodeURIComponent(name)}`)
  await expect(hotels.nth(0)).toContainText('No reviews yet') // five stars, so it comes first
  await expect(hotels.nth(1)).toContainText('5.0')
  await expect(hotels.nth(1)).toContainText('1 review')
  await page.getByLabel('Sort by').selectOption('Best guest rating')
  await expect(page).toHaveURL(/sort=guestRating/)
  await expect(hotels.nth(0)).toContainText('5.0')
  await expectAccessible(page)
  await page.getByLabel('Guest rating', { exact: true }).selectOption('4.5 or more')
  await expect(page).toHaveURL(/rating=4\.5/)
  await expect(hotels).toHaveCount(1)
  await page.reload()
  await expect(page.getByLabel('Guest rating', { exact: true })).toHaveValue('4.5')
  await expect(hotels).toHaveCount(1)
})

test('reviews fit the screen @both', async ({ asManager: { page }, hotel, request }) => {
  const [stay] = await review(request, hotel, [3, `A${'a'.repeat(300)} and more`])
  for (const path of [`/hotels/${hotel.id}`, `/manage/hotels/${hotel.id}/reviews`]) {
    await page.goto(path)
    await expect(page.getByRole('article').filter({ hasText: 'and more' })).toBeVisible()
    await fits(page)
    await expectAccessible(page)
  }
  await signOut(page)
  await signInAsGuest(page)
  await page.goto(`/my-bookings/${stay}`)
  await page.getByRole('button', { name: 'Edit review' }).click()
  await expect(page.getByRole('radio', { name: '3 stars, Okay' })).toBeFocused()
  await fits(page)
})
