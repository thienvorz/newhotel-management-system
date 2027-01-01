// Does a customer keep their place in a flash sale queue while the tab is hidden?
// Chrome runs the timers of a tab once a minute after it has been hidden for 5 minutes, and the
// server gives the place away after 45 s of silence. Here Chrome starts doing so after 10 s, which
// a feature parameter allows, so that the experiment takes about a minute and a half.
//
// In the same hidden tab, compares a chain of ordinary timers with the requests of the app, whose
// timers run in a worker (src/flash/alarm.ts). Then lets the customer in, to see that they are still there.
//
// Talks to the browser directly: Playwright makes every page believe that it is being looked at.
// Needs the E2E stack (see README) and a screen. Usage: node docs/experiments/hidden-tab-queue.mjs
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const WEB = process.env.E2E_URL ?? 'http://127.0.0.1:15173'
const HIDDEN_S = 75
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function call(method, path, body, token) {
  const response = await fetch(`${WEB}/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
  return response.json()
}

const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const manager = (await call('POST', '/auth/login', { email: 'manager@hotel.com', password: 'password123' })).accessToken
const hotel = await call('POST', '/hotels', { name: `Hidden tab ${randomUUID().slice(0, 8)}`, city: 'E2E Town', starRating: 1, amenityIds: [1] }, manager)
const room = await call('POST', `/hotels/${hotel.id}/rooms`, { roomNumber: '1', roomType: 'DELUXE', capacity: 2, price: 100 }, manager)
const sale = await call('POST', `/manager/hotels/${hotel.id}/flash-sales`, {
  name: 'Hidden tab', roomIds: [room.id], checkIn: day(20), checkOut: day(21), price: 50,
  startsAt: new Date(Date.now() + 2000).toISOString(), endsAt: new Date(Date.now() + 900_000).toISOString(),
}, manager)
await sleep(2500)
const person = { email: `first-${randomUUID()}@example.com`, password: 'password123', fullName: 'First' }
const first = (await call('POST', '/auth/register', person)).accessToken
await call('POST', `/flash-sales/${sale.id}/queue`, undefined, first)

const second = await call('POST', '/auth/register', { ...person, email: `hidden-${randomUUID()}@example.com` })

const profile = await mkdtemp(join(tmpdir(), 'hidden-tab-'))
const PORT = 9333
const browser = spawn(chromium.executablePath(), [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/10', 'about:blank',
])
try {
  const list = async () => (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  let target
  for (let i = 0; !target && i < 50; i++) {
    await sleep(200)
    target = (await list().catch(() => [])).find(({ type, url }) => type === 'page' && url === 'about:blank')
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve) => (socket.onopen = resolve))
  const waiting = new Map()
  const polls = []
  socket.onmessage = ({ data }) => {
    const { id, result, method, params } = JSON.parse(data)
    if (method === 'Network.requestWillBeSent' && params.request.url.includes('/queue/')) polls.push(Date.now())
    waiting.get(id)?.(result)
  }
  let serial = 0
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      waiting.set(++serial, resolve)
      socket.send(JSON.stringify({ id: serial, method, params }))
    })
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails))
    return result.value
  }
  const until = async (expression) => {
    for (let i = 0; i < 50; i++, await sleep(200)) if (await evaluate(expression).catch(() => false)) return
    throw new Error(`Waited in vain for ${expression}`)
  }

  await send('Network.enable')
  await send('Page.navigate', { url: `${WEB}/flash-sales` })
  await until(`document.querySelector('h1') !== null`)
  const tokens = JSON.stringify({ accessToken: second.accessToken, refreshToken: second.refreshToken })
  await evaluate(`new Promise((resolve) => {
    const open = indexedDB.open('hotel', 1)
    open.onsuccess = () => {
      const transaction = open.result.transaction('session', 'readwrite')
      transaction.objectStore('session').put(${tokens}, 'tokens')
      transaction.oncomplete = resolve
    }
  })`)
  await send('Page.navigate', { url: `${WEB}/flash-sales/${sale.id}` })
  const button = `[...document.querySelectorAll('button')].find((b) => b.textContent === 'Join the queue')`
  await until(`${button} !== undefined`)
  await evaluate(`${button}.click()`)
  await until(`document.querySelector('h2').textContent === 'You are next'`)

  await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }) // another tab in front
  await sleep(1000)
  if (await evaluate(`document.visibilityState !== 'hidden'`)) throw new Error('The page is not hidden, so this shows nothing')

  polls.splice(0, polls.length, Date.now())
  await evaluate(`{
    window.ticks = [Date.now()]
    const tick = () => { ticks.push(Date.now()); setTimeout(tick, 2000) }
    setTimeout(tick, 2000)
  }`)
  await sleep(HIDDEN_S * 1000)
  const ticks = [...(await evaluate('ticks')), Date.now()]
  const requests = [...polls, Date.now()]
  const row = (times) => ({ times: times.length - 2, 'longest silence (s)': Math.max(...times.slice(1).map((t, i) => t - times[i])) / 1000 })
  const { Browser } = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
  console.log(`${Browser}, hidden for ${HIDDEN_S} s, both want to act every 2 s`)
  console.table({ 'ordinary timers': row(ticks), "the app's requests": row(requests) })

  const { id } = await call('POST', `/flash-sales/${sale.id}/reservations`, { guests: 1, gateway: 'STRIPE' }, first)
  await call('POST', `/reservations/${id}/cancel`, undefined, first)
  await sleep(5000)
  console.log('Still hidden:', await evaluate(`document.visibilityState === 'hidden'`), '| title of the tab:', await evaluate('document.title'))
  await send('Browser.close')
} finally {
  browser.kill()
  await sleep(1000)
  await rm(profile, { recursive: true, force: true }).catch(() => undefined)
}
