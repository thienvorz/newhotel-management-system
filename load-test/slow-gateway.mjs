// Usage: node load-test/slow-gateway.mjs <variant> <poolSize> <rounds>
// How many bookings/s survive when the payment gateway takes 1 s to answer?
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API, LT, dbCheck, k6, log, reset, save, sleep, sql, sqlFile, up } from './lib.mjs';

const [variant, pool, rounds = '3'] = process.argv.slice(2);
const HOLD = 40;
const metric = async (n) => (await (await fetch(`${API}/actuator/metrics/${n}`)).json()).measurements[0].value;

process.env.DB_POOL_SIZE = pool; // read by docker-compose.yml
await up(variant);
sqlFile('reset.sql');
k6('load.js', null, { WARMUP: '1', WARMUP_SECONDS: 20 });

for (let run = 1; run <= Number(rounds); run++) {
  await reset();
  const dir = `results/slow-gateway/${variant}-pool${pool}`;
  const raw = `${dir}/run${run}.k6.json`;
  // k6() blocks, so run it in a child process to keep sampling the pool meanwhile.
  const p = spawn(process.execPath, ['--input-type=module', '-e',
    `import {k6} from ${JSON.stringify(new URL('./lib.mjs', import.meta.url).href)}; console.log(JSON.stringify(k6('slow-gateway.js', ${JSON.stringify(raw)}, {GATEWAY:'RAZORPAY', HOLD:${HOLD}})))`]);
  let out = '', err = '', done = false;
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  const finished = new Promise((ok, ko) => p.on('close', (c) => { done = true; c === 0 ? ok() : ko(new Error(err)); }));
  const samples = [];
  while (!done) {
    await Promise.race([sleep(5000), finished]);
    if (!done) samples.push({ active: await metric('hikaricp.connections.active'), waiting: await metric('hikaricp.connections.pending'), appCpu: await metric('process.cpu.usage') });
  }
  await finished;
  const m = JSON.parse(readFileSync(join(LT, raw))).metrics;
  // Steady state only: payments completed 10-40 s after the first booking.
  const bookingsPerSecond = Number(sql(`SELECT count(*) / 30.0 FROM payments, (SELECT min(created_at) t0 FROM reservations) s WHERE created_at >= t0 + interval '10 s' AND created_at < t0 + interval '40 s'`));
  const n = (k) => m[k]?.values.count ?? 0;
  const res = { scenario: 'slow-gateway', variant, dbPool: Number(pool), gatewayDelayMs: 1000, vus: 100, run, at: new Date().toISOString(), bookingsPerSecond,
    latencyMs: m.http_req_duration.values, requests: n('http_reqs'), confirmed: n('r_200_confirmed'), r_5xx: n('r_5xx'), networkErrors: n('r_network_error'),
    errorSamples: JSON.parse(out), poolSamples: samples, db: dbCheck() };
  save(join(LT, `${dir}/run${run}.json`), res);
  log(`${variant} pool=${pool} #${run}: ${bookingsPerSecond.toFixed(1)} bookings/s, p50=${res.latencyMs.med.toFixed(0)}ms p95=${res.latencyMs['p(95)'].toFixed(0)}ms ok=${res.confirmed}/${res.requests} 5xx=${res.r_5xx}`,
    JSON.stringify(samples.slice(2, 6)));
}
