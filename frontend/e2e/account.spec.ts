import type { Page } from '@playwright/test'
import { expect, expectAccessible, loseAnswer, PASSWORD, photo, UPLOAD, signIn, signOut, test } from './fixtures.ts'

const NEW_PASSWORD = 'matkhau-moi'

const headerPhoto = (page: Page) => page.getByRole('link', { name: /^Account/ }).locator('img')
const section = (page: Page, name: string) => page.getByRole('region', { name })

async function changePassword(page: Page, current: string) {
  await page.getByLabel('Current password').fill(current)
  await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD)
  await page.getByLabel('Repeat new password').fill(NEW_PASSWORD)
  await page.getByRole('button', { name: 'Change password' }).click()
}

test('changes name and phone number @both', async ({ page, customer }) => {
  await page.getByRole('link', { name: 'Account: E2E Guest' }).click()
  const details = section(page, 'Details')
  await expect(details.getByText(customer)).toBeVisible()
  await expectAccessible(page)

  await details.getByLabel('Phone number').fill('call me')
  await details.getByRole('button', { name: 'Save changes' }).click()
  await expect(details.getByLabel('Phone number')).toHaveAccessibleDescription(/Enter a phone number/)
  await details.getByLabel('Phone number').fill('+84 90 123 4567')
  await details.getByLabel('Full name').fill('Nguyễn Văn An')
  await details.getByRole('button', { name: 'Save changes' }).click()
  await expect(details.getByRole('status')).toHaveText('Your changes have been saved.')
  await expect(page.getByRole('link', { name: 'Account: Nguyễn Văn An' })).toBeVisible()

  await page.reload()
  await expect(details.getByLabel('Phone number')).toHaveValue('+84 90 123 4567')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
})

test('uploads, replaces and removes a photo', async ({ page, customer }) => {
  expect(customer).toBeTruthy()
  await page.goto('/account')
  const photos = section(page, 'Photo')
  await photos.getByLabel('Choose a photo').setInputFiles(await photo(page, 'image/jpeg'))
  await expect(photos.getByRole('status')).toHaveText('Your photo has been saved.', UPLOAD)
  await expect(headerPhoto(page)).toHaveJSProperty('naturalWidth', 96)
  await expect(photos.locator('img')).toHaveJSProperty('naturalWidth', 256)
  const first = await headerPhoto(page).getAttribute('src')
  await expectAccessible(page)

  await photos.getByLabel('Choose another photo').setInputFiles(await photo(page, 'image/webp'))
  await expect(headerPhoto(page)).not.toHaveAttribute('src', first ?? '', UPLOAD)
  await expect(headerPhoto(page)).toHaveJSProperty('naturalWidth', 96)

  await photos.getByRole('button', { name: 'Remove photo' }).click()
  await expect(photos.getByRole('status')).toHaveText('Your photo has been removed.')
  await expect(headerPhoto(page)).toHaveCount(0)
})

test('explains which photos do not work', async ({ page, customer }) => {
  expect(customer).toBeTruthy()
  await page.goto('/account')
  const photos = section(page, 'Photo')
  const choose = (mimeType: string, buffer: Buffer) => photos.getByLabel('Choose a photo').setInputFiles({ name: 'file', mimeType, buffer })

  await choose('application/pdf', Buffer.from('%PDF'))
  await expect(photos.getByRole('alert')).toHaveText('Please choose a JPEG, PNG or WebP photo.')
  await choose('image/jpeg', Buffer.alloc(10 * 1024 * 1024 + 1))
  await expect(photos.getByRole('alert')).toContainText('larger than 10 MB')
  // As large as allowed, so this gets through nginx to the server, which looks inside.
  await choose('image/jpeg', Buffer.alloc(10 * 1024 * 1024))
  await expect(photos.getByRole('alert')).toContainText("We can't read this photo", UPLOAD)
})

test('changing the password signs out other devices but not this one', async ({ page, customer, browser }) => {
  const other = await browser.newPage()
  await signIn(other, customer, PASSWORD)
  await expect(other.getByRole('button', { name: 'Sign out' })).toBeVisible()

  await page.goto('/account')
  await changePassword(page, 'not-the-password')
  await expect(page.getByLabel('Current password')).toHaveAccessibleDescription('This is not your current password.')
  await changePassword(page, PASSWORD)
  await expect(section(page, 'Password').getByRole('status')).toContainText('Your password has been changed.')

  await other.goto('/my-bookings')
  await expect(other).toHaveURL('/sign-in')
  await page.goto('/my-bookings')
  await expect(page.getByText('You have no bookings yet')).toBeVisible()
  await signOut(page)
  await signIn(page, customer, NEW_PASSWORD)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await other.close()
})

test('stays signed in if the answer to a password change gets lost', async ({ page, customer }) => {
  expect(customer).toBeTruthy()
  await page.goto('/account')
  await page.route('**/api/v1/me/password', loseAnswer, { times: 1 })
  await changePassword(page, PASSWORD)
  await expect(section(page, 'Password').getByRole('status')).toContainText('Your password has been changed.')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible()
})
