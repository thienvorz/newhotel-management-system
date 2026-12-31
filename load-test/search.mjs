// Usage: node load-test/search.mjs <variant> <cache: on|off> <rounds>
// Search speed over 1M inventory rows, and what 200 identical searches on a cold cache cost the DB.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API, LT, k6, log, quietHost, save, sql, sqlFile, up } from './lib.mjs';

const [variant, cache, rounds = '2'] = process.argv.slice(2);
process.env.SEARCH_CACHE = String(cache === 'on');
const flush = () => execFileSync('docker', ['exec', 'hre-loadtest-redis-1', 'redis-cli', 'FLUSHALL']);
const cacheCounts = async () => Object.fromEntries([...(await (await fetch(`${API}/actuator/prometheus`)).text())
  .matchAll(/^search_cache_total\{.*result="(\w+)".*\} (\S+)$/gm)].map((m) => [m[1], Number(m[2])]));
const minus = (a, b) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v - (b[k] ?? 0)]));

await up(variant);
if (sql('SELECT count(*) FROM hotels WHERE id > 200000') === '0') { log('seeding 1M inventory rows'); sqlFile('seed-search.sql'); }
k6('search.js', null, { HOLD: 40 }); // JVM warm-up
const dir = `results/search/${variant}-cache-${cache}`;
for (let run = 1; run <= Number(rounds); run++) {
  flush();
  const hostBusyBeforePct = await quietHost(25, 6);
  const before = await cacheCounts();
  const raw = `${dir}/run${run}.k6.json`;
  k6('search.js', raw, { HOLD: 30 });
  const m = JSON.parse(readFileSync(join(LT, raw))).metrics;
  const cacheResults = minus(await cacheCounts(), before);

  // Stampede: the most expensive search, 200 times at once, nothing cached.
  flush();
  const b2 = await cacheCounts();
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const body = JSON.stringify({ checkIn: day(5), checkOut: day(8) });
  const t0 = performance.now();
  const times = (await Promise.all(Array.from({ length: 200 }, async () => {
    const r = await fetch(`${API}/api/v1/hotels/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    await r.text(); if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return performance.now() - t0;
  }))).sort((a, b) => a - b);
  const res = { scenario: 'search', variant, cache, run, at: new Date().toISOString(), hostBusyBeforePct, inventoryRows: Number(sql('SELECT count(*) FROM room_inventory')),
    searchesPerSecond: m.http_reqs.values.count / 30, latencyMs: m.http_req_duration.values, failedPct: 100 * (1 - m.checks.values.rate), cacheResults,
    stampede: { requests: 200, medianMs: times[100], slowestMs: times[199], cacheResults: minus(await cacheCounts(), b2) } };
  save(join(LT, `${dir}/run${run}.json`), res);
  log(`${variant} cache=${cache} #${run} (host ${hostBusyBeforePct}% busy): ${res.searchesPerSecond.toFixed(0)} searches/s p50=${res.latencyMs.med.toFixed(0)}ms p95=${res.latencyMs['p(95)'].toFixed(0)}ms failed=${res.failedPct}%`,
    JSON.stringify(cacheResults), 'stampede', JSON.stringify(res.stampede));
}
