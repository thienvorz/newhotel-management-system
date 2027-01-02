import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { addDays } from '../src/lib/dates.ts'
import { expect, expectAccessible, loseAnswer, signIn } from './fixtures.ts'
import { addBooking, quote, sql, test, today } from './manager.ts'

const statusOf = (booking: number) => sql(`SELECT status FROM reservations WHERE id = ${booking}`)
const howMany = async (name: string) => Number(await sql(`SELECT count(*) FROM hotels WHERE name = ${quote(name)}`))

test('a double click on "Add hotel" adds one, which then gets a room', async ({ asManager: { page }, name }) => {
  await page.getByRole('link', { name: 'Add a hotel' }).click()
  await page.getByRole('button', { name: 'Add hotel' }).click()
  await expect(page.getByLabel('Hotel name')).toHaveAccessibleDescription("Enter the hotel's name.")
  await page.getByLabel('Hotel name').fill(name)
  await page.getByLabel('City').fill('E2E Town')
  await page.getByRole('button', { name: 'Add hotel' }).dblclick()
  await expect(page.getByText('The hotel has been added')).toBeFocused()
  expect(await howMany(name)).toBe(1)

  await page.getByRole('button', { name: 'Add a room' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Room number').fill('7')
  await dialog.getByLabel('Price per night').fill('12,5')
  await dialog.getByRole('button', { name: 'Add room' }).click()
  await expect(dialog.getByLabel('Price per night')).toHaveAccessibleDescription(/such as 120/)
  await dialog.getByLabel('Price per night').fill('99.50')
  await dialog.getByRole('button', { name: 'Add room' }).click()
  await expect(page.getByText('Room 7 has been added.')).toBeVisible()
  await expect(page.getByText('$99.50')).toBeVisible()

  await page.getByRole('button', { name: 'Add a room' }).click()
  await dialog.getByLabel('Room number').fill('7')
  await dialog.getByLabel('Price per night').fill('80')
  await dialog.getByRole('button', { name: 'Add room' }).click()
  await expect(dialog.getByLabel('Room number')).toHaveAccessibleDescription('This hotel already has a room with this number.')
})

test('finds the new hotel when the answer is lost, instead of adding another', async ({ asManager: { page }, name }) => {
  await page.route('**/api/v1/hotels', loseAnswer)
  await page.goto('/manage/hotels/new')
  await page.getByLabel('Hotel name').fill(name)
  await page.getByLabel('City').fill('E2E Town')
  await page.getByRole('button', { name: 'Add hotel' }).click()
  await expect(page.getByText('The hotel has been added')).toBeVisible({ timeout: 15_000 })
  expect(await howMany(name)).toBe(1)
})

test('asks before sending a hotel again, also after a reload', async ({ asManager: { page }, name }) => {
  await page.route('**/api/v1/hotels', (route) => route.abort('connectionreset'))
  await page.goto('/manage/hotels/new')
  await page.getByLabel('Hotel name').fill(name)
  await page.getByLabel('City').fill('E2E Town')
  await page.getByRole('button', { name: 'Add hotel' }).click()
  const unknown = page.getByRole('heading', { name: "We don't know if your hotel was added" })
  await expect(unknown).toBeVisible({ timeout: 20_000 })
  await page.unroute('**/api/v1/hotels')
  await page.reload()
  await expect(unknown).toBeVisible()
  expect(await howMany(name)).toBe(0)
  await page.getByRole('button', { name: 'Send it again' }).click()
  await expect(page.getByText('The hotel has been added')).toBeVisible()
  expect(await howMany(name)).toBe(1)
})

test('checks a guest in and, after a warning, out early, although both answers get lost', async ({ asManager: { page }, hotel, request }) => {
  const stay = await addBooking(hotel, 'CONFIRMED', 0, 3)
  await page.route('**/check-*', loseAnswer)
  await page.goto(`/manage/hotels/${hotel.id}`)
  await page.getByRole('button', { name: 'Check in Jane Customer' }).click()
  await expect(page.getByText('Jane Customer is checked in to room 101.')).toBeFocused({ timeout: 10_000 })

  await page.getByRole('button', { name: 'Check out Jane Customer' }).click()
  const dialog = page.getByRole('dialog', { name: 'Check out early, without a refund?' })
  await expect(dialog).toContainText('3 nights left')
  await expect(dialog).toContainText('The guest gets no money back for them.')
  await dialog.getByRole('button', { name: 'Keep checked in' }).click()
  await expect(page.getByRole('button', { name: 'Check out Jane Customer' })).toBeFocused()
  expect(await statusOf(stay)).toBe('CHECKED_IN')

  await page.getByRole('button', { name: 'Check out Jane Customer' }).click()
  await dialog.getByRole('button', { name: 'Check out, no refund' }).click()
  await expect(page.getByText('Jane Customer has checked out of room 101.')).toBeVisible({ timeout: 10_000 })
  expect(await statusOf(stay)).toBe('CHECKED_OUT')
  const free = await request.get(`/api/v1/hotels/${hotel.id}/rooms?checkIn=${addDays(today, 1)}&checkOut=${addDays(today, 3)}`)
  expect(await free.json()).toHaveLength(2)
})

test('says why a guest cannot be checked in', async ({ asManager: { page }, hotel }) => {
  await addBooking(hotel, 'CHECKED_IN', -3, 0)
  await addBooking(hotel, 'CONFIRMED', 0, 2)
  await page.goto(`/manage/hotels/${hotel.id}`)
  await page.getByRole('button', { name: 'Check in' }).click()
  await expect(page.getByRole('alert')).toContainText('Room 101 still has its last guest checked in.')
  await page.getByRole('link', { name: 'In the house' }).click()
  await expect(page.getByText('1 booking', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Check out' }).click()
  await expect(page.getByRole('dialog', { name: 'Check out?' })).toBeVisible() // the stay is over, no nights are lost
})

test('filters bookings by day and status, over more than one page', async ({ asManager: { page }, hotel }) => {
  await sql(`INSERT INTO reservations (customer_id, hotel_id, room_id, check_in, check_out, guests, total_amount, status)
    SELECT 3, ${hotel.id}, ${hotel.rooms[0]!.id}, '${addDays(today, 5)}', '${addDays(today, 6)}', 1, n, CASE WHEN n > 21 THEN 'CONFIRMED' ELSE 'CANCELLED' END FROM generate_series(1, 23) n`)
  await page.goto(`/manage/hotels/${hotel.id}`)
  await expect(page.getByRole('heading', { name: 'No bookings' })).toBeVisible()
  await page.getByRole('link', { name: 'Next 7 days' }).click()
  await expect(page.getByText('23 bookings')).toBeVisible()
  await page.getByRole('link', { name: 'Next', exact: true }).click()
  await expect(page.getByText('Page 2 of 2')).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(3)

  await page.getByLabel('Status').selectOption('Confirmed')
  await page.getByRole('button', { name: 'Show' }).click()
  await expect(page.getByText('2 bookings')).toBeVisible()
  await page.reload()
  await expect(page.getByText('2 bookings')).toBeVisible()
  await page.getByLabel('To', { exact: true }).fill(addDays(today, -1))
  await page.getByRole('button', { name: 'Show' }).click()
  await expect(page.getByLabel('To', { exact: true })).toHaveAccessibleDescription(/Choose a day after/)
})

test('shows who has booked a room before it is taken out of use', async ({ asManager: { page, headers }, hotel, request }) => {
  await addBooking(hotel, 'CONFIRMED', 30, 32)
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
  const sale = await request.post(`/api/v1/manager/hotels/${hotel.id}/flash-sales`, {
    headers,
    data: { name: 'Spring', roomIds: [hotel.rooms[0]!.id], checkIn: addDays(today, 40), checkOut: addDays(today, 42), price: 50, startsAt: at(1), endsAt: at(2) },
  })
  expect(sale.ok()).toBe(true)
  await page.goto(`/manage/hotels/${hotel.id}/rooms`)
  await page.getByRole('button', { name: 'Change status of room 101' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Maintenance').check()
  await expect(dialog.getByRole('listitem')).toHaveText(/Jane Customer, .*\(Confirmed\)/)
  await expect(dialog).toContainText('It is held for the flash sale “Spring”')
  await dialog.getByRole('button', { name: 'Change status' }).click()
  await expect(page.getByText('Room 101 is now: Maintenance.')).toBeVisible()
  expect(await sql(`SELECT status FROM rooms WHERE id = ${hotel.rooms[0]!.id}`)).toBe('MAINTENANCE')
})

test('does not overwrite what someone else saved in the meantime', async ({ asManager: { page, headers }, hotel, request }) => {
  await page.goto(`/manage/hotels/${hotel.id}/details`)
  await page.getByLabel('Address').fill('2 New Street')
  const other = { name: hotel.name, city: 'Elsewhere', address: '1 Test Street', starRating: 3, checkInTime: '15:00', amenityIds: [1, 2], version: 0 }
  expect((await request.put(`/api/v1/hotels/${hotel.id}`, { headers, data: other })).ok()).toBe(true)

  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Someone else changed this' })).toContainText('City: was “E2E Town”, is now “Elsewhere”')
  await expect(page.getByText('Check-in from: was “”, is now “3:00 PM”')).toBeVisible()
  expect(await sql(`SELECT address FROM hotels WHERE id = ${hotel.id}`)).toBe('1 Test Street')
  await page.getByRole('button', { name: 'Save my changes on top' }).click()
  await expect(page.getByText('Your changes have been saved.')).toBeVisible()
  expect(await sql(`SELECT city, address FROM hotels WHERE id = ${hotel.id}`)).toBe('Elsewhere|2 New Street')
  await expect(page.getByLabel('Pool')).toBeChecked()
})

test('closes a hotel only after saying what goes on, still serves its guests, and opens it again', async ({ asManager: { page }, hotel, request }) => {
  const stay = await addBooking(hotel, 'CONFIRMED', 0, 1)
  await addBooking(hotel, 'CONFIRMED', 100, 102)
  await page.goto(`/manage/hotels/${hotel.id}/details`)
  await page.getByRole('button', { name: 'Close hotel…' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('2 bookings will go on as if nothing had happened')
  const confirm = dialog.getByRole('button', { name: 'Close hotel' })
  await expect(confirm).toBeDisabled()
  await dialog.getByLabel("Type the hotel's name to go on").fill(hotel.name)
  await page.route(`**/api/v1/hotels/${hotel.id}`, (route) => (route.request().method() === 'DELETE' ? loseAnswer(route) : route.continue()))
  await confirm.click()

  await expect(page.getByText('This hotel is closed')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Check in' }).click()
  await expect(page.getByText('is checked in to room 101')).toBeVisible()
  expect(await statusOf(stay)).toBe('CHECKED_IN')
  await page.goto(`/manage/hotels/${hotel.id}/rooms`)
  await expect(page.getByText('Nothing can be changed while it is closed')).toBeVisible()
  expect((await request.get(`/api/v1/hotels/${hotel.id}`)).status()).toBe(404)

  await page.goto('/manage')
  await page.getByRole('link', { name: 'Closed', exact: true }).click()
  await expect(page.getByText(/^\d+ closed hotels?$/)).toBeVisible()
  await page.getByRole('link', { name: hotel.name }).click()
  await page.getByRole('button', { name: 'Open hotel again…' }).click()
  await page.route('**/reopen', loseAnswer)
  await page.getByRole('dialog').getByRole('button', { name: 'Open hotel', exact: true }).click()
  await expect(page.getByText('The hotel is open again.')).toBeFocused()
  await expect(page.getByRole('link', { name: 'Details' })).toBeVisible()
  expect((await request.get(`/api/v1/hotels/${hotel.id}`)).status()).toBe(200)
})

test('warns that a flash sale goes on when its hotel is opened again', async ({ asManager: { page, headers }, hotel, request }) => {
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
  const sale = await request.post(`/api/v1/manager/hotels/${hotel.id}/flash-sales`, {
    headers,
    data: { name: 'Spring', roomIds: [hotel.rooms[0]!.id], checkIn: addDays(today, 40), checkOut: addDays(today, 42), price: 50, startsAt: at(1), endsAt: at(2) },
  })
  expect(sale.ok()).toBe(true)
  expect((await request.delete(`/api/v1/hotels/${hotel.id}`, { headers })).ok()).toBe(true)
  await page.goto(`/manage/hotels/${hotel.id}`)
  await page.getByRole('button', { name: 'Open hotel again…' }).click()
  await expect(page.getByRole('dialog')).toContainText('1 flash sale that is not over will sell again')
  await expectAccessible(page)
})

test('shows names as they are, and runs nothing in them', async ({ asManager: { page }, hotel, name }) => {
  const evil = '<img src=x onerror="document.title=1">'
  const email = `evil-${randomUUID()}@example.com`
  await sql(`INSERT INTO users (email, password, full_name, role) VALUES ('${email}', 'none', ${quote(evil)}, 'CUSTOMER'); UPDATE hotels SET name = ${quote(`${name} ${evil}`)} WHERE id = ${hotel.id}`)
  await addBooking(hotel, 'CONFIRMED', 0, 2, 0, `(SELECT id FROM users WHERE email = '${email}')`)
  await page.goto(`/manage/hotels/${hotel.id}`)
  await expect(page.getByRole('heading', { level: 2, name: evil })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${name} ${evil}`)

  await sql(`DELETE FROM room_inventory WHERE room_id = ${hotel.rooms[0]!.id}; DELETE FROM reservations WHERE hotel_id = ${hotel.id}; DELETE FROM users WHERE email = '${email}'`)
})

test('keeps managers out of other hotels, but not admins', async ({ asManager: { page }, hotel }) => {
  await sql(`UPDATE hotels SET manager_id = 1 WHERE id = ${hotel.id}`)
  await page.goto(`/manage/hotels/${hotel.id}`)
  await expect(page.getByRole('heading', { name: "You don't manage this hotel" })).toBeVisible()
  await page.goto('/manage/hotels/999999999')
  await expect(page.getByRole('heading', { name: 'Hotel not found' })).toBeVisible()
})

test('the admin sees the figures and every hotel, page by page', async ({ page, hotel }) => {
  await addBooking(hotel, 'CONFIRMED', 1, 2)
  await signIn(page, 'admin@hotel.com')
  await expect(page).toHaveURL('/admin')
  await expect(page.getByText('Revenue')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Most booked hotels' })).toBeVisible()
  await page.getByRole('link', { name: 'Manage', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'All hotels' })).toBeVisible()
  const card = page.getByRole('link', { name: hotel.name })
  await expect(page.getByText(/^Page 1 of/)).toBeVisible() // so that the first page is not skipped while it loads
  while (!(await card.isVisible())) {
    const now = (await page.getByText(/^Page \d+ of/).textContent()) ?? ''
    await page.getByRole('link', { name: 'Next', exact: true }).click()
    await expect(page.getByText(now, { exact: true })).toBeHidden()
    await expect(page.locator('ul[aria-busy=false]')).toBeVisible()
  }
  await card.click()
  await expect(page.getByRole('heading', { level: 1, name: hotel.name })).toBeVisible()
})

async function check(page: Page) {
  await expectAccessible(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
}

test('hotel lists, forms and bookings are accessible and fit the screen @both', async ({ asManager: { page }, hotel }) => {
  await addBooking(hotel, 'CHECKED_IN', -1, 2, 1)
  await expect(page.getByText(/^\d+ hotels$/)).toBeVisible()
  await check(page)
  await page.goto('/manage/hotels/new')
  await expect(page.getByLabel('Hotel name')).toBeVisible()
  await check(page)
  await page.goto(`/manage/hotels/${hotel.id}`)
  await page.getByRole('button', { name: 'Check out' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await check(page)
})

test('rooms and details are accessible and fit the screen @both', async ({ asManager: { page }, hotel }) => {
  await addBooking(hotel, 'CONFIRMED', 0, 2)
  await addBooking(hotel, 'CHECKED_IN', -1, 2, 1)
  await page.goto(`/manage/hotels/${hotel.id}/rooms`)
  await page.getByRole('button', { name: 'Change status of room 101' }).click()
  await page.getByLabel('Maintenance').check()
  await expect(page.getByText('These bookings stay as they are')).toBeVisible()
  await check(page)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Edit room 101' }).click()
  await check(page)
  await page.goto(`/manage/hotels/${hotel.id}/details`)
  await page.getByRole('button', { name: 'Close hotel…' }).click()
  await expect(page.getByLabel("Type the hotel's name to go on")).toBeVisible()
  await check(page)
})
