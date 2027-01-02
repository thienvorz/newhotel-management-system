import { expect, expectAccessible, signIn, test } from './fixtures.ts'

const PUBLIC = ['/', '/flash-sales', '/flash-sales/999999', '/hotels', '/hotels?city=Atlantis', '/hotels/1', '/hotels/999999', '/sign-in', '/register', '/nowhere']

for (const path of PUBLIC) {
  test(`${path} is accessible and fits the screen @both`, async ({ page }) => {
    await page.goto(path)
    await expect(page.locator('main').getByRole('heading').first()).toBeAttached()
    await page.waitForLoadState('networkidle')
    await expectAccessible(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  })
}

test('the pages behind a login are accessible @both', async ({ page }) => {
  await signIn(page, 'admin@hotel.com')
  await expect(page).toHaveURL('/admin')
  const heading = page.locator('main').getByRole('heading', { level: 1 })
  await expect(heading).toBeVisible()
  await expectAccessible(page)
  await page.goto('/my-bookings')
  await expect(heading).toBeVisible()
  await expectAccessible(page)
})

test('moves the focus to a new page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page.locator('main')).toBeFocused()
})

test('serves pages and files with the right headers', async ({ request }) => {
  const html = await request.get('/hotels/1')
  expect(html.status()).toBe(200)
  expect(html.headers()['cache-control']).toBe('no-cache')
  expect(html.headers()['content-security-policy']).toContain("script-src 'self';")
  const script = /src="(\/assets\/[^"]+)"/.exec(await html.text())?.[1] ?? ''
  const file = await request.get(script)
  expect(file.headers()['cache-control']).toContain('immutable')
  expect(file.headers()['content-encoding']).toBe('gzip')
  expect(file.headers()['content-security-policy']).toBeTruthy()
  expect((await request.get('/assets/gone.js')).status()).toBe(404)
})
