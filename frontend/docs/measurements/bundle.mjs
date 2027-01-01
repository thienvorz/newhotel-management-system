// What splitting the code by page saves: the JavaScript of a first visit with and without it.
// Usage: node docs/measurements/bundle.mjs
import { readdir, readFile, rm } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'

const outDir = 'dist-single'
await build({ logLevel: 'error', build: { outDir, rollupOptions: { output: { inlineDynamicImports: true } } } })
const files = (await readdir(`${outDir}/assets`)).filter((f) => f.endsWith('.js'))
const sizes = await Promise.all(files.map(async (f) => gzipSync(await readFile(`${outDir}/assets/${f}`), { level: 6 }).length))
console.log(`Without splitting: ${files.length} file(s), ${(sizes.reduce((a, b) => a + b, 0) / 1024).toFixed(1)} KB gzip on every page`)
await rm(outDir, { recursive: true })
