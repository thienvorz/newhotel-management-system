import type { Page } from '@playwright/test'
import { expect, expectAccessible, loseAnswer, photo, UPLOAD } from './fixtures.ts'
import { test, type Hotel } from './manager.ts'

const photos = (page: Page) => page.getByRole('region', { name: 'Photos' })
const items = (page: Page) => photos(page).getByRole('listitem')
/** The ids in the order shown. */
const order = (page: Page) => items(page).evaluateAll((all) => all.map((item) => (item as HTMLElement).dataset.photo))

/** Widths tell the photos apart: 601, 602 and so on. */
const choose = async (page: Page, widths: number[]) =>
  Promise.all(widths.map((width) => photo(page, 'image/jpeg', { width, height: 400, name: `${width}.jpg` })))

async function addPhotos(page: Page, hotel: Hotel, widths: number[]) {
  await page.goto(`/manage/hotels/${hotel.id}/details`)
  await expect(photos(page)).toBeVisible()
  await photos(page).getByLabel('Add photos').setInputFiles(await choose(page, widths))
  await expect(photos(page).getByText(new RegExp(`^${widths.length} photos? added\\.$`))).toBeVisible(UPLOAD)
}

test('guests see the photos, the cover in the search, and what there is to know', async ({ asManager: { page }, hotel, name }) => {
  // A city of its own, so that no cached search is in the way.
  await page.goto(`/manage/hotels/${hotel.id}/details`)
  await page.getByLabel('City').fill(name)
  await page.getByLabel('Phone number').fill('call me')
  await page.getByLabel('Check-in from').selectOption('2:00 PM')
  await page.getByLabel('Check-out until').selectOption('11:30 AM')
  await page.getByLabel('House rules').fill('No smoking.\n<b>No pets.</b>')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByLabel('Phone number')).toHaveAccessibleDescription(/Enter a phone number/)
  await page.getByLabel('Phone number').fill('+84 90 123 4567')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Your changes have been saved.')).toBeVisible()
  await addPhotos(page, hotel, [601, 602, 603])

  await page.goto(`/hotels?city=${encodeURIComponent(name)}`)
  const cover = page.getByRole('article').locator('img')
  await expect(cover).toHaveJSProperty('complete', true)
  await expect(cover).toHaveAttribute('srcset', /\/480\.jpg 480w, .*\/601\.jpg 601w$/)
  await page.getByRole('link', { name: hotel.name }).click()

  const info = page.getByRole('region', { name: 'Good to know' })
  await expect(info).toContainText('From 2:00 PM')
  await expect(info).toContainText('Until 11:30 AM')
  await expect(info).toContainText('<b>No pets.</b>')
  await expect(info.getByRole('link', { name: '+84 90 123 4567' })).toHaveAttribute('href', 'tel:+84901234567')
  await expectAccessible(page)

  await page.getByRole('button', { name: 'View photo 2 of 3' }).click()
  const large = page.getByRole('dialog', { name: `Photos of ${hotel.name}` })
  await expect(large.getByRole('status')).toHaveText('Photo 2 of 3')
  await expect(large.getByRole('img')).toHaveAttribute('src', /602\.jpg$/)
  await expect.poll(() => large.getByRole('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await page.keyboard.press('ArrowRight')
  await expect(large.getByRole('status')).toHaveText('Photo 3 of 3')
  await large.getByRole('button', { name: 'Next' }).click()
  await expect(large.getByRole('status')).toHaveText('Photo 1 of 3')
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'View photo 2 of 3' })).toBeFocused()
})

test('orders photos with the keyboard, chooses a cover and removes one', async ({ asManager: { page }, hotel, request }) => {
  await addPhotos(page, hotel, [601, 602, 603])
  const [a, b, c] = await order(page)
  await expectAccessible(page)

  const later = (n: number) => page.getByRole('button', { name: `Move photo ${n} later` })
  await later(1).focus()
  await page.keyboard.press('Enter')
  await expect(later(2)).toBeFocused() // the same photo, in its new place
  await expect(items(page).first()).toHaveAttribute('data-photo', b ?? '')
  await expect(photos(page).getByText('This photo is now number 2 of 3.')).toBeAttached()

  await page.route('**/photos/order', loseAnswer, { times: 1 })
  await page.getByRole('button', { name: 'Make cover: photo 3' }).click()
  await expect.poll(() => order(page)).toEqual([c, b, a])
  await expect(items(page).first()).toContainText('Cover')
  const shown = async () => ((await (await request.get(`/api/v1/hotels/${hotel.id}`)).json()) as { photos: { id: string }[] }).photos.map(({ id }) => id)
  await expect.poll(shown).toEqual([c, b, a])
  await expect(page.getByRole('alert')).toBeHidden()

  await page.getByRole('button', { name: 'Remove photo 1' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove photo' }).click()
  await expect(page.getByText('The photo has been removed.')).toBeFocused()
  expect(await shown()).toEqual([b, a])
})

test('no move gets lost while an earlier one is still being saved', async ({ asManager: { page }, hotel, request }) => {
  await addPhotos(page, hotel, [601, 602, 603])
  const [a, b, c] = await order(page)
  const sent: unknown[] = []
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/photos/order', async (route) => {
    sent.push((route.request().postDataJSON() as { photoIds: unknown }).photoIds)
    if (sent.length === 1) await held
    await route.continue()
  })

  await page.getByRole('button', { name: 'Make cover: photo 2' }).click()
  await expect.poll(() => order(page)).toEqual([b, a, c])
  await page.getByRole('button', { name: 'Make cover: photo 3' }).click()
  await expect.poll(() => order(page)).toEqual([c, b, a])
  await page.getByRole('button', { name: 'Move photo 2 later' }).click()
  await expect.poll(() => order(page)).toEqual([c, a, b])
  release()

  const saved = async () => ((await (await request.get(`/api/v1/hotels/${hotel.id}`)).json()) as { photos: { id: string }[] }).photos.map(({ id }) => id)
  await expect.poll(saved).toEqual([c, a, b])
  expect(sent).toEqual([
    [b, a, c],
    [c, a, b],
  ])
  expect(await order(page)).toEqual([c, a, b])
  await expect(page.getByRole('alert')).toBeHidden()
})

test('adds the good photos and says what is wrong with the others', async ({ asManager: { page }, hotel }) => {
  await page.goto(`/manage/hotels/${hotel.id}/details`)
  const [first, second] = await choose(page, [601, 602])
  await photos(page)
    .getByLabel('Add photos')
    .setInputFiles([first!, { name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('<script>') }, { name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') }, second!])
  await expect(photos(page).getByText('2 photos added.')).toBeVisible(UPLOAD)
  await expect(photos(page).getByRole('alert')).toContainText("broken.jpg: We can't read this photo.")
  await expect(photos(page).getByRole('alert')).toContainText('plan.pdf: Please choose a JPEG, PNG or WebP photo.')
  await expect(photos(page).locator('[data-photo]')).toHaveCount(2)
})

test('stops at 20 photos', async ({ asManager: { page }, hotel }) => {
  await addPhotos(page, hotel, Array.from({ length: 19 }, (_, i) => 100 + i))
  await photos(page).getByLabel('Add photos').setInputFiles(await choose(page, [601, 602]))
  await expect(photos(page).getByRole('alert')).toContainText('602.jpg: A hotel can have at most 20 photos.')
  await expect(photos(page).getByText('1 photo added.')).toBeVisible()
  await expect(photos(page).getByLabel('Add photos')).toBeDisabled()
})

test('tells a second manager that the photos have changed, instead of undoing it', async ({ asManager: { page }, hotel, context }) => {
  await addPhotos(page, hotel, [601, 602])
  const [a, b] = await order(page)
  const other = await context.newPage()
  await other.goto(`/manage/hotels/${hotel.id}/details`)
  await expect(items(other)).toHaveCount(2)

  await page.getByRole('button', { name: 'Remove photo 1' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove photo' }).click()
  await expect(page.getByText('The photo has been removed.')).toBeVisible()

  // No refresh in between: the other tab still shows both.
  await other.evaluate(() => document.querySelector<HTMLButtonElement>('[data-move=cover]')?.click())
  await expect(photos(other).getByRole('alert')).toContainText('Someone else changed the photos')
  expect(a).toBeTruthy()
  await expect.poll(() => order(other)).toEqual([b])
})

const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

test("the manager's photos fit the screen @both", async ({ asManager: { page }, hotel }) => {
  await addPhotos(page, hotel, [601, 602, 603])
  await expectAccessible(page)
  await fits(page)
})

test('the photos guests see fit the screen @both', async ({ asManager: { page }, hotel }) => {
  await addPhotos(page, hotel, [601, 602, 603, 604, 605, 606, 607])
  await page.goto(`/hotels/${hotel.id}`)
  await page.getByRole('button', { name: 'View photo 6 and 1 more' }).click()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Close' })).toBeInViewport()
  await expect(page.getByRole('dialog').getByRole('img')).toBeInViewport({ ratio: 1 })
  await expectAccessible(page)
  await fits(page)
  await page.getByRole('button', { name: 'Close' }).click()
  await expectAccessible(page)
  await fits(page)
})
