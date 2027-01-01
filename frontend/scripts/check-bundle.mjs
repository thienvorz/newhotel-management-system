// Fails if a page needs more JavaScript than allowed. Counts what a first visit to the page
// downloads: the entry, the page's own file, and everything they import. Measured with gzip -6;
// nginx compresses a little less (level 1).
// Usage: npm run build && npm run bundle
import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'

const KB = 1024
const LIMITS = JSON.parse(await readFile('bundle-limits.json', 'utf8'))
const dist = process.argv[2] ?? 'dist'
const manifest = JSON.parse(await readFile(`${dist}/.vite/manifest.json`, 'utf8'))

const sizes = new Map()
async function size(file) {
  if (!sizes.has(file)) sizes.set(file, gzipSync(await readFile(`${dist}/${file}`), { level: 6 }).length)
  return sizes.get(file)
}

function filesOf(key, seen = new Set()) {
  const chunk = manifest[key]
  if (!chunk) throw new Error(`${key} is not in the build, update bundle-limits.json`)
  if (seen.has(chunk.file)) return seen
  seen.add(chunk.file)
  chunk.imports?.forEach((next) => filesOf(next, seen))
  return seen
}

let failed = false
const rows = []
for (const [page, limitKb] of Object.entries(LIMITS)) {
  const files = new Set([...filesOf('index.html'), ...(page === 'index.html' ? [] : filesOf(page))])
  const kb = (await Promise.all([...files].map(size))).reduce((a, b) => a + b, 0) / KB
  const ok = kb <= limitKb
  failed ||= !ok
  rows.push({ page, 'gzip KB': Number(kb.toFixed(1)), 'limit KB': limitKb, files: files.size, ok })
}
console.table(rows)

const pages = Object.entries(manifest).filter(([key, chunk]) => chunk.isDynamicEntry && !(key in LIMITS))
if (pages.length) {
  console.error('No limit set for', pages.map(([key]) => key).join(', '))
  failed = true
}
process.exit(failed ? 1 : 0)
