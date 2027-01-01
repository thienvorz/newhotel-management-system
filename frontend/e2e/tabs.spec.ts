import { expect, sendTogether, signOut, spoilAccessToken, test } from './fixtures.ts'

const TABS = 4

// The real backend ends every session if a refresh token is used twice, so still being signed in
// at the end is the proof. Repeated, because a race may go well once.
test('tabs whose requests all fail at once refresh the session once', async ({ page, context, customer }) => {
  expect(customer).toBeTruthy()
  const tabs = [page, ...(await Promise.all(Array.from({ length: TABS - 1 }, () => context.newPage())))]
  await Promise.all(tabs.map((tab) => tab.goto('/')))

  for (let round = 1; round <= 5; round++) {
    let rejected = 0
    let refreshes = 0
    const count = (response: { url: () => string; status: () => number }) => {
      if (response.url().endsWith('/reservations/me') && response.status() === 401) rejected++
      if (response.url().endsWith('/auth/refresh')) refreshes++
    }
    context.on('response', count)
    await spoilAccessToken(page)
    await sendTogether(context, '**/api/v1/reservations/me', TABS)
    await Promise.all(tabs.map((tab) => tab.goto('/my-bookings')))
    await Promise.all(tabs.map((tab) => expect(tab.getByText('You have no bookings yet')).toBeVisible()))
    expect({ round, rejected, refreshes }).toEqual({ round, rejected: TABS, refreshes: 1 })
    context.off('response', count)
    await context.unroute('**/api/v1/reservations/me')
  }
  await expect(page.getByRole('link', { name: 'Account: E2E Guest' })).toBeVisible()
})

test('signing out in one tab signs out the others', async ({ page, context, customer }) => {
  expect(customer).toBeTruthy()
  const other = await context.newPage()
  await other.goto('/my-bookings')
  await expect(other.getByRole('link', { name: 'Account: E2E Guest' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(other).toHaveURL('/sign-in')
  await expect(other.getByRole('link', { name: 'Account: E2E Guest' })).toHaveCount(0)
})

test('signing in in one tab signs in the others', async ({ page, context, customer }) => {
  await signOut(page)
  const other = await context.newPage()
  await other.goto('/sign-in')
  await page.goto('/sign-in')
  await page.getByLabel('Email').fill(customer)
  await page.getByLabel('Password').fill('matkhau-e2e')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(other.getByRole('link', { name: 'Account: E2E Guest' })).toBeVisible()
  await expect(other).toHaveURL('/')
})

test('a session ended by the server leads to the sign-in page', async ({ page, customer, request }) => {
  expect(customer).toBeTruthy()
  const refreshToken = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const open = indexedDB.open('hotel', 1)
        open.onsuccess = () => {
          const read = open.result.transaction('session').objectStore('session').get('tokens')
          read.onsuccess = () => resolve((read.result as { refreshToken: string }).refreshToken)
        }
      }),
  )
  await request.post('/api/v1/auth/logout', { data: { refreshToken } })
  await spoilAccessToken(page)
  await page.goto('/my-bookings')
  await expect(page).toHaveURL('/sign-in')
})
