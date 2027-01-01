// Question: after tab A writes to storage and releases a Web Lock, does tab B, which gets the lock
// next, always read A's write? Each tab increments a shared counter under the lock. Any increment
// that goes missing means a tab read an old value although it held the lock.
// Usage: node docs/experiments/lock-storage-visibility.mjs [chrome|msedge]
import { createServer } from 'node:http'
import { chromium } from '@playwright/test'

const TABS = 4
const ROUNDS = 1500
const server = createServer((_, res) => res.setHeader('Content-Type', 'text/html').end('<title>t</title>'))
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const url = `http://127.0.0.1:${server.address().port}/`
const browser = await chromium.launch({ channel: process.argv[2] })

async function run(kind) {
  const context = await browser.newContext()
  const pages = await Promise.all(Array.from({ length: TABS }, () => context.newPage()))
  await Promise.all(pages.map((p) => p.goto(url)))
  await Promise.all(
    pages.map((p) =>
      p.evaluate(
        async ([kind, rounds]) => {
          const db = await new Promise((ok, fail) => {
            const r = indexedDB.open('x', 1)
            r.onupgradeneeded = () => r.result.createObjectStore('s')
            r.onsuccess = () => ok(r.result)
            r.onerror = () => fail(r.error)
          })
          const idb = (mode, f) =>
            new Promise((ok, fail) => {
              const tx = db.transaction('s', mode)
              const r = f(tx.objectStore('s'))
              tx.oncomplete = () => ok(r.result)
              tx.onerror = () => fail(tx.error)
            })
          for (let i = 0; i < rounds; i++) {
            await navigator.locks.request('l', async () => {
              if (kind === 'localStorage') {
                localStorage.setItem('n', String(Number(localStorage.getItem('n') ?? 0) + 1))
              } else {
                const n = (await idb('readonly', (s) => s.get('n'))) ?? 0
                await idb('readwrite', (s) => s.put(n + 1, 'n'))
              }
            })
          }
        },
        [kind, ROUNDS],
      ),
    ),
  )
  await new Promise((r) => setTimeout(r, 500))
  const fresh = await context.newPage()
  await fresh.goto(url)
  const total = await fresh.evaluate(
    (kind) =>
      kind === 'localStorage'
        ? Number(localStorage.getItem('n'))
        : new Promise((ok) => {
            const r = indexedDB.open('x', 1)
            r.onsuccess = () => {
              const g = r.result.transaction('s').objectStore('s').get('n')
              g.onsuccess = () => ok(g.result)
            }
          }),
    kind,
  )
  await context.close()
  const expected = TABS * ROUNDS
  return { kind, expected, total, lost: expected - total }
}

console.log(browser.browserType().name(), browser.version(), `${TABS} tabs x ${ROUNDS} rounds`)
for (const kind of ['localStorage', 'indexedDB']) console.log(JSON.stringify(await run(kind)))
await browser.close()
server.close()
