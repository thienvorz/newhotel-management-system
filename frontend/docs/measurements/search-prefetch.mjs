// What loading the next page of results ahead is worth: the time from clicking "Next" until
// the new results are on screen, in a build with and one without it.
//
// Usage, with the stack of e2e/docker-compose.yml running: node docs/measurements/search-prefetch.mjs
// Adds 2,000 hotels from load-test/sql/seed-search.sql to that stack's database and removes them after.
import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { cpus, release, totalmem } from 'node:os'
import { build, preview } from 'vite'

const API = 'http://127.0.0.1:18082'
const ROUNDS = 3
const TURNS = 8
// The preset "Fast 4G" of Chrome's developer tools.
const FAST_4G = { offline: false, latency: 165, downloadThroughput: (9e6 / 8) * 0.9, uploadThroughput: (1.5e6 / 8) * 0.9 }
const SCENARIOS = [
  { name: 'Fast 4G, đọc 1 giây rồi bấm', network: FAST_4G, readMs: 1000 },
  { name: 'Fast 4G, bấm liên tục', network: FAST_4G, readMs: 0 },
  { name: 'localhost, đọc 1 giây rồi bấm', network: null, readMs: 1000 },
]

const sql = (input) => execFileSync('docker', ['exec', '-i', 'hre-e2e-postgres-1', 'psql', '-q', '-v', 'ON_ERROR_STOP=1', '-U', 'hotel', '-d', 'hotel_reservation'], { input })
const cleanUp = () => sql('DELETE FROM hotels WHERE id > 200000; VACUUM ANALYZE;')

const builds = {}
for (const prefetch of ['off', 'on']) {
  process.env.VITE_PREFETCH = prefetch
  const outDir = `dist-prefetch-${prefetch}`
  await build({ logLevel: 'error', build: { outDir } })
  const server = await preview({ logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: API } } } })
  builds[prefetch] = { outDir, server, url: server.resolvedUrls.local[0] }
}

/** Each run asks for another minimum price, or the backend would answer from the cache the run before filled. */
let price = 1000 + (Math.floor(Date.now() / 1000) % 500)

async function run(browser, prefetch, { network, readMs }) {
  const page = await browser.newPage()
  let requests = 0
  page.on('request', (r) => (requests += r.url().includes('size=12') ? 1 : 0))
  if (network) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', network)
  }
  await page.goto(`${builds[prefetch].url}hotels?minPrice=${price++}`)
  await page.locator('a[rel=next]').waitFor()
  const times = []
  for (let turn = 0; turn < TURNS; turn++) {
    await page.waitForTimeout(readMs)
    times.push(
      await page.evaluate(
        () =>
          new Promise((done) => {
            const first = () => document.querySelector('ul[aria-busy=false] article a')?.getAttribute('href')
            const before = first()
            const start = performance.now()
            document.querySelector('a[rel=next]').click()
            const look = () => {
              const now = first()
              if (now && now !== before) requestAnimationFrame(() => done(performance.now() - start))
              else requestAnimationFrame(look)
            }
            requestAnimationFrame(look)
          }),
      ),
    )
  }
  await page.close()
  return { times, requests }
}

const quantile = (sorted, q) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))])

const browser = await chromium.launch()
const results = []
try {
  cleanUp()
  sql(await readFile('../load-test/sql/seed-search.sql'))
  for (const prefetch of ['off', 'on']) await run(browser, prefetch, { network: null, readMs: 0 }) // warm up
  for (const scenario of SCENARIOS) {
    const collected = { off: { times: [], requests: 0 }, on: { times: [], requests: 0 } }
    for (let round = 0; round < ROUNDS; round++) {
      // Alternate who goes first, so that neither always profits from a warmer database.
      for (const prefetch of round % 2 ? ['on', 'off'] : ['off', 'on']) {
        const { times, requests } = await run(browser, prefetch, scenario)
        collected[prefetch].times.push(...times)
        collected[prefetch].requests += requests
      }
    }
    for (const [prefetch, { times, requests }] of Object.entries(collected)) {
      const sorted = times.toSorted((a, b) => a - b)
      results.push({ scenario: scenario.name, prefetch, samples: times.length, p50: quantile(sorted, 0.5), p95: quantile(sorted, 0.95), max: Math.round(sorted.at(-1)), requests, times: times.map(Math.round) })
    }
  }
} finally {
  cleanUp()
  await browser.close()
  for (const { server, outDir } of Object.values(builds)) {
    await server.close()
    await rm(outDir, { recursive: true })
  }
}

await mkdir('docs/measurements/results', { recursive: true })
const environment = { date: new Date().toISOString(), cpu: cpus()[0].model.trim(), threads: cpus().length, memoryGb: Math.round(totalmem() / 2 ** 30), os: `${process.platform} ${release()}`, node: process.version, chromium: browser.version() }
await writeFile('docs/measurements/results/search-prefetch.json', JSON.stringify({ environment, rounds: ROUNDS, turns: TURNS, results }, null, 2) + '\n')
console.table(results.map((row) => ({ ...row, times: undefined })))
