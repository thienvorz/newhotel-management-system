import { expect, PASSWORD, signIn, test } from './fixtures.ts'

test('registers, signs out and signs in again', async ({ page, customer }) => {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await signIn(page, customer, PASSWORD)
  await expect(page.getByText(customer)).toBeVisible()
  await page.reload()
  await expect(page.getByText(customer)).toBeVisible()
})

test('explains what is wrong', async ({ page, customer }) => {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await signIn(page, customer, 'not-the-password')
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password.')

  await page.goto('/register')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByLabel('Full name')).toHaveAccessibleDescription('Enter your full name.')
  await page.getByLabel('Full name').fill('An')
  await page.getByLabel('Email').fill(customer)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toHaveText('This email is already registered.')
})

test('asks to sign in first, then goes to the page that was wanted', async ({ page, customer }) => {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
  await page.goto('/my-bookings')
  await expect(page).toHaveURL('/sign-in')
  await page.getByLabel('Email').fill(customer)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL('/my-bookings')
  await expect(page.getByText('You have no bookings yet')).toBeVisible()
})

test('does not send a customer to a page a manager wanted', async ({ page }) => {
  await page.goto('/manage')
  await expect(page).toHaveURL('/sign-in')
  await page.getByLabel('Email').fill('customer@hotel.com')
  await page.getByLabel('Password').fill('password123')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL('/')
})

const ROLES = [
  { email: 'customer@hotel.com', home: '/', allowed: ['/my-bookings'], denied: ['/manage', '/admin'] },
  { email: 'manager@hotel.com', home: '/manage', allowed: ['/manage'], denied: ['/my-bookings', '/admin'] },
  { email: 'admin@hotel.com', home: '/admin', allowed: ['/manage', '/admin'], denied: ['/my-bookings'] },
]
for (const { email, home, allowed, denied } of ROLES) {
  test(`${email} sees only the pages of that role`, async ({ page }) => {
    await signIn(page, email)
    await expect(page).toHaveURL(home)
    for (const path of allowed) {
      await expect(page.getByRole('navigation', { name: 'Main' }).locator(`a[href="${path}"]`)).toBeVisible()
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
    }
    for (const path of denied) {
      await expect(page.getByRole('navigation', { name: 'Main' }).locator(`a[href="${path}"]`)).toHaveCount(0)
      await page.goto(path)
      await expect(page.getByText('This page is not for your account')).toBeVisible()
    }
  })
}
