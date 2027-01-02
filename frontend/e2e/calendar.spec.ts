import type { APIRequestContext, Page } from '@playwright/test'
import { addDays } from '../src/lib/dates.ts'
import { expect, expectAccessible, loseAnswer } from './fixtures.ts'
import { addBooking, sql, test, today, type Hotel } from './manager.ts'

// Seven hours ahead of the server.
test.use({ timezoneId: 'Asia/Ho_Chi_Minh' })

const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()

async function addSale(request: APIRequestContext, headers: Record<string, string>, hotel: Hotel, patch: object = {}) {
  const data = { name: 'Spring', roomIds: [hotel.rooms[1]!.id], checkIn: addDays(today, 5), checkOut: addDays(today, 7), price: 50, startsAt: at(1), endsAt: at(2), ...patch }
  const response = await request.post(`/api/v1/manager/hotels/${hotel.id}/flash-sales`, { headers, data })
  expect(response.ok()).toBe(true)
  return ((await response.json()) as { id: number }).id
}
const salesOf = async (hotel: Hotel) => Number(await sql(`SELECT count(*) FROM flash_sales WHERE hotel_id = ${hotel.id}`))
const square = (page: Page, name: RegExp) => page.getByRole('gridcell', { name })
const long = (days: number) => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(Date.parse(addDays(today, days)))

async function fillIn(page: Page, hotel: Hotel, rooms = [0, 1]) {
  await page.goto(`/manage/hotels/${hotel.id}/flash-sales/new`)
  await page.getByLabel('Name').fill('Spring')
  await chooseStay(page)
  for (const room of rooms) await page.getByLabel(`Room ${hotel.rooms[room]!.roomNumber}, usually $100`).check()
  await page.getByLabel('Price per night').fill('59.5')
  await page.getByLabel('Opens').fill(`${addDays(today, 2)}T05:00`)
  await page.getByLabel('Ends').fill(`${addDays(today, 2)}T09:00`)
}

/** Nights 40 and 41 from today. */
async function chooseStay(page: Page) {
  await page.getByRole('button', { name: /Check-in/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Choose your dates' })
  await expect(dialog.getByRole('grid').first()).toBeVisible()
  for (const days of [40, 42]) {
    const label = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(Date.parse(addDays(today, days)))
    const day = dialog.getByRole('button', { name: label }).first()
    await expect(async () => {
      if (!(await day.isVisible())) await dialog.getByRole('button', { name: /next month/i }).click()
      await expect(day).toBeVisible({ timeout: 1000 })
    }).toPass()
    await day.click()
  }
  await dialog.getByRole('button', { name: 'Done' }).click()
}

test('the calendar tells free, booked and held nights apart', async ({ asManager: { page, headers }, hotel, request }) => {
  const booking = await addBooking(hotel, 'CONFIRMED', 1, 3)
  await addSale(request, headers, hotel)
  await page.goto(`/manage/hotels/${hotel.id}`)
  await page.getByRole('link', { name: 'Calendar' }).click()
  await expect(square(page, /Room 101/).first()).toBeVisible()
  const night = (room: string, days: number) => square(page, new RegExp(`Room ${room}, .*${long(days)}`))
  await expect(night('101', 1)).toHaveAccessibleName(/: Confirmed, Jane Customer$/)
  await expect(night('101', 2)).toHaveAccessibleName(/: Confirmed, Jane Customer$/)
  await expect(night('101', 3)).toHaveAccessibleName(/: Free$/)
  await expect(night('102', 6)).toHaveAccessibleName(/: Held for a flash sale, Spring$/)
  await expect(night('102', 7)).toHaveAccessibleName(/: Free$/)

  await night('101', 2).click()
  const dialog = page.getByRole('dialog', { name: 'Room 101: Confirmed' })
  await expect(dialog).toContainText(`#${booking}`)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(night('101', 2)).toBeFocused()
  await night('101', 2).click()
  await dialog.getByRole('link', { name: 'Find in bookings' }).click()
  await expect(page.getByRole('heading', { name: 'Jane Customer' })).toBeVisible()
  await page.goBack()
  await night('102', 5).click()
  await page.getByRole('dialog').getByRole('link', { name: 'Go to flash sales' }).click()
  await expect(page.getByRole('heading', { name: 'Spring' })).toBeVisible()
})

test('200 rooms over 90 days: reaches every night by keyboard, with few of them in the page', async ({ asManager: { page }, hotel }) => {
  await sql(`INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price, status) SELECT ${hotel.id}, (1000 + n)::text, 'DELUXE', 2, 100, 'AVAILABLE' FROM generate_series(1, 198) n;
    WITH r AS (INSERT INTO reservations (customer_id, hotel_id, room_id, check_in, check_out, guests, total_amount, status)
      SELECT 3, hotel_id, id, '${addDays(today, 88)}', '${addDays(today, 95)}', 2, 300, 'CONFIRMED' FROM rooms WHERE hotel_id = ${hotel.id} AND room_number = '1198' RETURNING id, room_id)
    INSERT INTO room_inventory (room_id, stay_date, booked, reservation_id) SELECT room_id, d::date, true, id FROM r, generate_series('${addDays(today, 88)}'::date, '${addDays(today, 94)}'::date, '1 day') d`)
  await page.goto(`/manage/hotels/${hotel.id}/calendar`)
  await page.getByLabel('Show').selectOption('90 days')
  await page.getByRole('button', { name: 'Show' }).click()
  const grid = page.getByRole('grid')
  await expect(page.getByRole('form', { name: 'Choose the days' })).toHaveCount(1)
  await expect(grid).toHaveAttribute('aria-rowcount', '201')
  await expect(grid).toHaveAttribute('aria-colcount', '91')
  expect(await page.getByRole('gridcell').count()).toBeLessThan(2000) // of 18,000

  const focused = page.locator('[role=gridcell]:focus')
  const row = () => page.getByRole('row').filter({ has: focused })
  await page.locator('[role=gridcell][tabindex="0"]').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await expect(row()).toHaveAttribute('aria-rowindex', '3')
  await expect(focused).toHaveAttribute('aria-colindex', '3')
  await page.keyboard.press('Control+End')
  await expect(row()).toHaveAttribute('aria-rowindex', '201')
  await expect(focused).toHaveAttribute('aria-colindex', '91')
  await expect(focused).toHaveAccessibleName(/^Room 1198, .*: Confirmed, Jane Customer$/)
  // Neither outside the box nor under the heading or the room column.
  const uncovered = () =>
    focused.evaluate((cell) => {
      const { left, top, width, height } = cell.getBoundingClientRect()
      return document.elementFromPoint(left + width / 2, top + height / 2) === cell
    })
  await expect.poll(uncovered).toBe(true)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toContainText('After ')
  await page.keyboard.press('Escape')
  await expect(focused).toHaveAttribute('aria-colindex', '91')

  for (const [key, rowIndex, column] of [['PageUp', null, '91'], ['Home', null, '2'], ['Control+Home', '2', '2']] as const) {
    await page.keyboard.press(key)
    await expect(focused).toHaveAttribute('aria-colindex', column)
    if (rowIndex) await expect(row()).toHaveAttribute('aria-rowindex', rowIndex)
    await expect.poll(uncovered).toBe(true)
  }
  // Scrolling far away with the mouse keeps the place of the keyboard.
  await grid.locator('..').evaluate((box) => box.scrollTo(3000, 6000))
  await expect(page.getByRole('rowheader', { name: /^Room 1140/ })).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(row()).toHaveAttribute('aria-rowindex', '3')
  await expect.poll(uncovered).toBe(true)
  await page.keyboard.press('Tab')
  await expect(focused).toHaveCount(0)
})

test('a double click creates one flash sale, at the time typed here', async ({ asManager: { page }, hotel }) => {
  await fillIn(page, hotel)
  await page.getByRole('button', { name: 'Put 2 rooms on sale' }).dblclick()
  await expect(page.getByText('The flash sale has been created.')).toBeFocused()
  await expect(page.getByText('1 flash sale', { exact: true })).toBeVisible()
  await expect(page.getByRole('article')).toContainText('2 of 2 rooms left')
  expect(await sql(`SELECT count(*), min(starts_at)::text, min(price) FROM flash_sales WHERE hotel_id = ${hotel.id}`)).toBe(`1|${addDays(today, 1)} 22:00:00|59.50`)
  await page.getByRole('link', { name: 'Show Spring on the calendar' }).click()
  await expect(square(page, /Held for a flash sale, Spring/)).toHaveCount(4)
})

test('finds the new sale when the answer is lost, instead of creating another', async ({ asManager: { page }, hotel }) => {
  await fillIn(page, hotel, [0])
  await page.route('**/flash-sales', (route) => (route.request().method() === 'POST' ? loseAnswer(route) : route.continue()))
  await page.getByRole('button', { name: 'Put 1 room on sale' }).click()
  await expect(page.getByText('The flash sale has been created.')).toBeVisible({ timeout: 15_000 })
  expect(await salesOf(hotel)).toBe(1)
})

test('asks before sending a sale again, also after a reload', async ({ asManager: { page }, hotel }) => {
  await fillIn(page, hotel, [0])
  await page.route('**/flash-sales', (route) => (route.request().method() === 'POST' ? route.abort('connectionreset') : route.continue()))
  await page.getByRole('button', { name: 'Put 1 room on sale' }).click()
  const unknown = page.getByRole('heading', { name: "We don't know if your flash sale was created" })
  await expect(unknown).toBeVisible({ timeout: 20_000 })
  await page.unroute('**/flash-sales')
  await page.reload()
  await expect(unknown).toBeVisible()
  expect(await salesOf(hotel)).toBe(0)
  await page.getByRole('button', { name: 'Send it again' }).click()
  await expect(page.getByText('The flash sale has been created.')).toBeVisible()
  expect(await salesOf(hotel)).toBe(1)
})

test('says which room was taken while the form was open, and checks the form first', async ({ asManager: { page }, hotel }) => {
  await fillIn(page, hotel)
  await page.getByLabel('Price per night').fill('100')
  await page.getByLabel('Ends').fill(`${addDays(today, 40)}T07:00`) // midnight UTC
  await page.getByRole('button', { name: 'Put 2 rooms on sale' }).click()
  await expect(page.getByLabel('Price per night')).toHaveAccessibleDescription(/usual price of room 101/)
  await expect(page.getByLabel('Ends')).toHaveAccessibleDescription(/in UTC/)
  await page.getByLabel('Price per night').fill('60')
  await page.getByLabel('Ends').fill(`${addDays(today, 40)}T06:59`)

  await addBooking(hotel, 'CONFIRMED', 41, 43)
  await page.getByRole('button', { name: 'Put 2 rooms on sale' }).click()
  await expect(page.getByText('Nothing has been created.')).toContainText('no longer chosen: 101.')
  await expect(page.getByLabel(/^Room 101/)).toBeHidden()
  expect(await salesOf(hotel)).toBe(0)
  await page.getByRole('button', { name: 'Put 1 room on sale' }).click()
  await expect(page.getByText('The flash sale has been created.')).toBeVisible()
})

test('ends a sale only after saying what that does, although the answer gets lost', async ({ asManager: { page, headers }, hotel, request }) => {
  const id = await addSale(request, headers, hotel)
  await page.goto(`/manage/hotels/${hotel.id}/flash-sales`)
  await page.getByRole('button', { name: 'End Spring' }).click()
  const dialog = page.getByRole('dialog', { name: 'End this flash sale now?' })
  await expect(dialog).toContainText('It will never open.')
  await expect(dialog).toContainText("A sale that has ended can't be opened again.")
  await dialog.getByRole('button', { name: 'Keep it' }).click()
  await expect(page.getByRole('button', { name: 'End Spring' })).toBeFocused()

  await sql(`UPDATE flash_sales SET starts_at = now() - interval '1 minute' WHERE id = ${id}`)
  await page.reload()
  await page.getByRole('button', { name: 'End Spring' }).click()
  await expect(dialog).toContainText('Rooms already bought stay bought')
  await page.route(`**/flash-sales/${id}`, loseAnswer)
  await dialog.getByRole('button', { name: 'End sale now' }).click()
  await expect(page.getByText('“Spring” has ended.')).toBeFocused({ timeout: 10_000 })
  await expect(page.getByRole('article')).toContainText('Ended')
  await expect(page.getByRole('button', { name: 'End Spring' })).toBeHidden()
  expect(await sql(`SELECT ends_at <= now() FROM flash_sales WHERE id = ${id}`)).toBe('t')
})

test('lists sales over more than one page, also of a closed hotel', async ({ asManager: { page, headers }, hotel, request }) => {
  await sql(`INSERT INTO flash_sales (hotel_id, name, room_type, capacity, check_in, check_out, price, rooms, starts_at, ends_at)
    SELECT ${hotel.id}, 'Old ' || n, 'DELUXE', 2, '${addDays(today, -5)}', '${addDays(today, -4)}', 50, 1, now() - n * interval '1 day' - interval '10 days', now() - n * interval '1 day' - interval '9 days' FROM generate_series(1, 23) n`)
  await page.goto(`/manage/hotels/${hotel.id}/flash-sales`)
  await expect(page.getByText('23 flash sales')).toBeVisible()
  await page.getByRole('link', { name: 'Next', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Old 23' })).toBeVisible()
  await addBooking(hotel, 'CONFIRMED', 1, 2)
  expect((await request.delete(`/api/v1/hotels/${hotel.id}`, { headers })).ok()).toBe(true)
  await page.goto(`/manage/hotels/${hotel.id}/flash-sales`)
  await expect(page.getByText('23 flash sales')).toBeVisible()
  await expect(page.getByRole('link', { name: 'New flash sale' })).toBeHidden()
  await page.getByRole('link', { name: 'Calendar', exact: true }).first().click()
  await expect(square(page, /Jane Customer/)).toHaveCount(1)
  await page.goto(`/manage/hotels/${hotel.id}/flash-sales/new`)
  await expect(page.getByText('Nothing can be changed while it is closed')).toBeVisible()
})

async function check(page: Page) {
  await expectAccessible(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
}

test('the calendar is accessible and fits the screen @both', async ({ asManager: { page, headers }, hotel, request }) => {
  await addBooking(hotel, 'CONFIRMED', -3, 2)
  await addSale(request, headers, hotel)
  await sql(`UPDATE rooms SET status = 'MAINTENANCE' WHERE id = ${hotel.rooms[0]!.id}`)
  await page.goto(`/manage/hotels/${hotel.id}/calendar`)
  await expect(square(page, /Jane Customer/).first()).toBeVisible()
  await check(page)
  await square(page, /Jane Customer/).first().click()
  await expect(page.getByRole('dialog')).toContainText('Before ')
  await check(page)
})

test('the flash sale pages are accessible and fit the screen @both', async ({ asManager: { page, headers }, hotel, request }) => {
  await addSale(request, headers, hotel)
  await page.goto(`/manage/hotels/${hotel.id}/flash-sales`)
  await page.getByRole('button', { name: 'End Spring' }).click()
  await check(page)
  await fillIn(page, hotel)
  await check(page)
  await page.getByLabel('Name').fill('')
  await page.getByLabel('Price per night').fill('500')
  await page.getByRole('button', { name: /on sale$/ }).click()
  await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true')
  await check(page)
})
