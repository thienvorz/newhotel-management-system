import AxeBuilder from '@axe-core/playwright'
import { expect, test as base, type APIRequestContext, type BrowserContext, type Page, type Route } from '@playwright/test'
import { randomUUID } from 'node:crypto'

export const PASSWORD = 'matkhau-e2e'

interface Fixtures {
  /** Fails the test on errors nobody would see, such as a script blocked by the security policy. */
  noSurprises: undefined
  /** The email of a new customer, signed in. */
  customer: string
}

export const test = base.extend<Fixtures>({
  noSurprises: [
    async ({ context }, use) => {
      const surprises: string[] = []
      context.on('weberror', (e) => surprises.push(String(e.error())))
      context.on('console', (m) => {
        // The browser logs every 4xx answer; tests provoke those on purpose.
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) surprises.push(m.text())
      })
      await use(undefined)
      expect(surprises).toEqual([])
    },
    { auto: true },
  ],
  customer: async ({ page }, use) => {
    const email = `e2e-${randomUUID()}@example.com`
    await page.goto('/register')
    await page.getByLabel('Full name').fill('E2E Guest')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(PASSWORD)
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
    await use(email)
  },
})
export { expect }

export async function signIn(page: Page, email: string, password = 'password123') {
  await page.goto('/sign-in')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Leaving the page before the tokens are deleted would keep the session, so this waits until they are. */
export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Sign in' })).toBeVisible()
}

export async function expectAccessible(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}

/** Makes the server reject the access token, as it does after 15 minutes, in every tab loaded after this. */
export async function spoilAccessToken(page: Page) {
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('hotel', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(new Error('cannot open'))
    })
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('session', 'readwrite')
      const store = transaction.objectStore('session')
      const read = store.get('tokens')
      read.onsuccess = () => {
        const tokens = read.result as { accessToken: string; refreshToken: string }
        store.put({ ...tokens, accessToken: tokens.accessToken.replace(/\.[^.]+$/, '.spoiled') }, 'tokens')
      }
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(new Error('cannot write'))
    })
    db.close()
  })
}

/** Lets matching requests go only once "count" of them are waiting, so that they fail at the same moment. */
export async function sendTogether(context: BrowserContext, url: string, count: number) {
  const waiting: (() => void)[] = []
  let open = false
  await context.route(url, async (route) => {
    if (!open) {
      await new Promise<void>((go) => {
        waiting.push(go)
        if (waiting.length === count) {
          open = true
          waiting.forEach((resume) => resume())
        }
      })
    }
    await route.continue()
  })
}

/** For calling the API directly. */
export async function tokenOf(request: APIRequestContext, email: string, password: string) {
  const response = await request.post('/api/v1/auth/login', { data: { email, password } })
  expect(response.ok()).toBe(true)
  return { Authorization: `Bearer ${((await response.json()) as { accessToken: string }).accessToken}` }
}

/** Carries out the request on the server but never tells the page. */
export async function loseAnswer(route: Route) {
  await route.fetch()
  await route.abort('connectionreset')
}

/**
 * How long to wait for uploaded photos. The server answers in well under a second, but the first photo on a
 * new stack also creates the bucket, and a large file takes seconds to get through a browser that shares the
 * machine with three others.
 */
export const UPLOAD = { timeout: 20_000 }

/** A real photo of the given size, drawn by the browser. */
export async function photo(page: Page, type: 'image/jpeg' | 'image/webp', { width = 1200, height = 800, color = 'teal', name = 'me' } = {}) {
  const url = await page.evaluate(
    ([type, width, height, color]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const context = canvas.getContext('2d')
      if (!context) throw new Error('no canvas')
      context.fillStyle = color
      context.fillRect(0, 0, width, height)
      return canvas.toDataURL(type)
    },
    [type, width, height, color] as const,
  )
  return { name, mimeType: type, buffer: Buffer.from(url.split(',')[1] ?? '', 'base64') }
}
