import { expect, expectAccessible, test } from './fixtures.ts'

test('finds a hotel from the home page and sees its free rooms @both', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('City').fill('Da Nang')
  await page.getByRole('button', { name: /Check-in/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Choose your dates' })
  await dialog.getByRole('button', { name: /next month/i }).click()
  await dialog.getByRole('gridcell').getByText('10', { exact: true }).first().click()
  await dialog.getByRole('gridcell').getByText('13', { exact: true }).first().click()
  await expect(dialog.getByText('3 nights', { exact: true })).toBeVisible()
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Search' }).click()

  await expect(page).toHaveURL(/checkIn=\d{4}-\d{2}-10&checkOut=\d{4}-\d{2}-13/)
  await expect(page.getByRole('status')).toHaveText('8 hotels found')
  await page.getByRole('article').first().getByRole('link').click()
  await expect(page.getByRole('heading', { name: 'Available rooms' })).toBeVisible()
  await expect(page.getByText(/^3 nights: \$/).first()).toBeVisible()
  await expectAccessible(page)
})

test('keeps filters in the address through reload and the back button', async ({ page }) => {
  await page.goto('/hotels?city=Hanoi')
  await expect(page.getByRole('status')).toHaveText('14 hotels found')
  await page.getByLabel('Hotel class').selectOption('5')
  await expect(page).toHaveURL(/stars=5/)
  await expect(page.getByRole('status')).not.toHaveText('14 hotels found')
  const filtered = await page.getByRole('status').textContent()
  await page.reload()
  await expect(page.getByLabel('Hotel class')).toHaveValue('5')
  await expect(page.getByRole('status')).toHaveText(filtered ?? '')
  await page.goBack()
  await expect(page.getByLabel('Hotel class')).toHaveValue('')
  await expect(page.getByRole('status')).toHaveText('14 hotels found')
})

test('sorts by price and turns pages', async ({ page }) => {
  await page.goto('/hotels?city=Hanoi')
  await page.getByLabel('Sort by').selectOption('price,asc')
  await expect(page).toHaveURL(/sort=price/)
  await expect(page.locator('ul[aria-busy=false]')).toBeVisible()
  const prices = (await page.getByRole('article').getByText(/^\$/).allTextContents()).map((t) => Number(t.replace(/[$,]/g, '')))
  expect(prices).toHaveLength(12)
  expect(prices).toEqual(prices.toSorted((a, b) => a - b))
  await page.getByRole('link', { name: 'Next' }).click()
  await expect(page.getByRole('article')).toHaveCount(2)
})

test('shows hostile text as text', async ({ page }) => {
  const attack = '<img src=x onerror="window.hacked=1">'
  await page.route('**/api/v1/hotels/search*', async (route) => {
    const response = await route.fetch()
    const json = (await response.json()) as { content: { name: string; address: string }[] }
    json.content.forEach((hotel) => Object.assign(hotel, { name: attack, address: attack }))
    await route.fulfill({ response, json })
  })
  await page.goto('/hotels')
  await expect(page.getByRole('link', { name: attack }).first()).toBeVisible()
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false)
  await page.unrouteAll({ behavior: 'wait' }) // the next page, loaded ahead, may still be on its way
})

test('filters in a dialog on a phone @mobile', async ({ page }) => {
  await page.goto('/hotels?city=Hanoi')
  await page.getByRole('button', { name: 'Filters' }).click()
  const dialog = page.getByRole('dialog', { name: 'Filters' })
  await dialog.getByLabel('Spa').check()
  await expect(page).toHaveURL(/amenities=4/)
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Show results' }).click()
  await expect(page.getByRole('button', { name: 'Filters (1)' })).toBeVisible()
})

test('drops a request as soon as its filters are gone', async ({ page }) => {
  // The next page is loaded ahead, and would rightly be dropped too if it were still on its way.
  const ahead = page.waitForResponse(/page=1&size=12/).then((response) => response.finished())
  await page.goto('/hotels?city=Hanoi')
  await ahead
  const aborted: string[] = []
  page.on('requestfailed', (r) => aborted.push((r.postDataJSON() as { starRating?: number }).starRating + ' ' + r.failure()?.errorText))
  await page.route('**/api/v1/hotels/search*', async (route) => {
    const { starRating } = route.request().postDataJSON() as { starRating?: number }
    if (starRating !== 5) await route.continue() // the search for 5 stars never gets an answer
  })
  await page.getByLabel('Hotel class').selectOption('5')
  await expect(page.locator('ul[aria-busy=true]')).toBeVisible()
  await page.getByLabel('Hotel class').selectOption('4')
  await expect(page.locator('ul[aria-busy=false]')).toBeVisible()
  expect(aborted).toEqual(['5 net::ERR_ABORTED'])
})
