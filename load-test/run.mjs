// Usage: node load-test/run.mjs <contention|load|expiry> <variant> <runNo>[,<runNo>...]
// variant = tag of the image hre-loadtest:<variant> (main | fix | nolock)
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { LT, API, compose, dbCheck, k6, log, reset, save, sleep, sql, sqlFile, token, up } from './lib.mjs';

const [scenarios, variant, runsArg = '1'] = process.argv.slice(2);
if (!scenarios || !variant) { console.error('usage: node run.mjs <contention,load|expiry> <main|fix|nolock> <1,2,3>'); process.exit(2); }
const runs = runsArg.split(',').map(Number);
const names = scenarios.split(',');
const count = (s, m) => s.metrics[m]?.values.count ?? 0;
const OUTCOMES = ['r_200_confirmed', 'r_200_not_confirmed', 'r_409_redis_lock', 'r_409_already_booked', 'r_409_other', 'r_4xx_other', 'r_5xx', 'r_network_error'];

/** Bookings per second in consecutive 10 s buckets, from created_at in the DB. */
const timeline = () => JSON.parse(sql(`SELECT coalesce(json_agg(n / 10.0 ORDER BY b), '[]') FROM (SELECT floor(extract(epoch FROM created_at - (SELECT min(created_at) FROM reservations)) / 10) b, count(*) n FROM reservations GROUP BY 1) t`));

async function contention(run) {
  for (const inventory of ['existing', 'missing']) {
    await reset();
    if (inventory === 'existing') sql("INSERT INTO room_inventory (room_id, stay_date, booked) SELECT 100001, (now() at time zone 'utc')::date + 30, false");
    const raw = `results/${variant}/contention-${inventory}/run${run}.k6.json`;
    const errors = k6('contention.js', raw);
    const s = JSON.parse(readFileSync(join(LT, raw)));
    const res = { scenario: 'contention', inventory, variant, run, at: new Date().toISOString(), requests: count(s, 'http_reqs'),
      ...Object.fromEntries(OUTCOMES.map((o) => [o, count(s, o)])),
      startLatenessMs: s.metrics.start_lateness_ms.values, latencyMs: s.metrics.http_req_duration.values, errorSamples: errors, db: dbCheck() };
    save(join(LT, `results/${variant}/contention-${inventory}/run${run}.json`), res);
    log(`contention/${inventory} ${variant} #${run}`, JSON.stringify(Object.fromEntries(OUTCOMES.map((o) => [o, res[o]]))), 'db', JSON.stringify(res.db));
  }
}

/** Host CPU busy % over 5 s (all processes, not only Docker). */
async function hostBusy() {
  const snap = () => os.cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y); return [a[0] + c.times.idle, a[1] + t]; }, [0, 0]);
  const a = snap(); await sleep(5000); const b = snap();
  return 100 * (1 - (b[0] - a[0]) / (b[1] - a[1]));
}
/** Other programs (Windows Update, browser) distort throughput: wait up to 5 min for a quiet host, and record the value either way. */
async function quietHost(limit = 25) {
  let busy;
  for (let i = 0; i < 60; i++) { busy = await hostBusy(); if (busy < limit) break; if (i % 6 === 0) log(`host busy ${busy.toFixed(0)}%, waiting`); }
  if (busy >= limit) log(`WARNING: host still ${busy.toFixed(0)}% busy`);
  return +busy.toFixed(1);
}

async function load(run) {
  await reset();
  const hostBusyBeforePct = await quietHost();
  const raw = `results/${variant}/load/run${run}.k6.json`;
  // Sample container CPU/memory once in the middle of each 60 s stage.
  const stats = [];
  const timers = [35, 100, 165].map((sec, i) => setTimeout(() => {
    const p = spawn('docker', ['stats', '--no-stream', '--format', '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}']);
    let o = ''; p.stdout.on('data', (d) => { o += d; }); p.on('close', () => stats.push({ stage: ['vus_50', 'vus_100', 'vus_200'][i], containers: o.trim().split('\n') }));
  }, sec * 1000));
  // k6() is synchronous, so run it in a child process to keep the timers alive.
  const errors = await new Promise((ok, ko) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e',
      `import {k6} from ${JSON.stringify(new URL('./lib.mjs', import.meta.url).href)}; console.log(JSON.stringify(k6('load.js', ${JSON.stringify(raw)})))`]);
    let o = '', e = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { e += d; });
    p.on('close', (c) => (c === 0 ? ok(JSON.parse(o)) : ko(new Error(e))));
  });
  timers.forEach(clearTimeout);
  const s = JSON.parse(readFileSync(join(LT, raw)));
  const HOLD = 60;
  const stages = Object.fromEntries(['vus_50', 'vus_100', 'vus_200'].map((st) => {
    const g = (m) => count(s, `${m}{scenario:${st}}`);
    const d = s.metrics[`http_req_duration{scenario:${st}}`].values;
    const reqs = g('http_reqs'), ok = g('r_200_confirmed');
    return [st, { requests: reqs, throughputRps: reqs / HOLD, p50: d.med, p95: d['p(95)'], p99: d['p(99)'], max: d.max,
      ...Object.fromEntries(OUTCOMES.map((o) => [o, g(o)])), errorRate: (reqs - ok) / reqs }];
  }));
  const db = dbCheck();
  const ok200 = count(s, 'r_200_confirmed');
  const res = { scenario: 'load', variant, run, at: new Date().toISOString(), holdSeconds: HOLD, hostBusyBeforePct, stages, errorSamples: errors,
    http200Confirmed: ok200, dbMatchesHttp: db.reservationsByStatus.CONFIRMED === ok200, db, bookingsPerSecondBy10s: timeline(), dockerStats: stats };
  save(join(LT, `results/${variant}/load/run${run}.json`), res);
  for (const [k, v] of Object.entries(stages)) log(`load ${variant} #${run} ${k} rps=${v.throughputRps.toFixed(1)} p50=${v.p50.toFixed(0)} p95=${v.p95.toFixed(0)} p99=${v.p99.toFixed(0)} err=${(v.errorRate * 100).toFixed(2)}%`);
  log('dbMatchesHttp', res.dbMatchesHttp, JSON.stringify(db));
}

async function expiry(run) {
  await reset();
  const UNPAID = 50, PAID = 20, NIGHTS = 2;
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const post = async (i, gateway) => (await fetch(`${API}/api/v1/reservations`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token(`lt${i}@loadtest.local`)}` },
    body: JSON.stringify({ roomId: 100000 + i, checkIn: day(10), checkOut: day(10 + NIGHTS), guests: 2, gateway }) })).status;
  const statuses = { paid: {}, unpaid: {} };
  const add = (o, s) => { o[s] = (o[s] || 0) + 1; };
  for (let i = 0; i < PAID; i++) add(statuses.paid, await post(100 + i, 'STRIPE'));
  // Spread creation over 60 s so expiries hit every phase of the 60 s scheduler cycle.
  const t0 = Date.now();
  for (let i = 0; i < UNPAID; i++) {
    await sleep(Math.max(0, t0 + i * (60000 / UNPAID) - Date.now()));
    add(statuses.unpaid, await post(1 + i, 'PAYPAL')); // loadtest PAYPAL = gateway timeout
  }
  const created = JSON.parse(sql(`SELECT json_build_object('unpaidCreated', count(*) FILTER (WHERE room_id <= 100050), 'windowSeconds', avg(extract(epoch FROM expires_at - created_at)) FILTER (WHERE room_id <= 100050)) FROM reservations`));
  let pending = -1; const deadline = Date.now() + 240000;
  while (Date.now() < deadline) {
    pending = Number(sql("SELECT count(*) FROM reservations WHERE status='PAYMENT_PENDING'"));
    if (pending === 0) break;
    await sleep(1000);
  }
  const after = JSON.parse(sql(`WITH d AS (SELECT extract(epoch FROM updated_at - expires_at) s FROM reservations WHERE status='CANCELLED' AND room_id <= 100050)
    SELECT json_build_object(
      'cancelledUnpaid', (SELECT count(*) FROM d),
      'releasedInventoryRows', (SELECT count(*) FROM room_inventory WHERE room_id <= 100050 AND NOT booked AND reservation_id IS NULL),
      'stillBookedUnpaidRows', (SELECT count(*) FROM room_inventory WHERE room_id <= 100050 AND booked),
      'paidStillConfirmed', (SELECT count(*) FROM reservations WHERE status='CONFIRMED'),
      'paidRowsStillBooked', (SELECT count(*) FROM room_inventory WHERE room_id > 100050 AND booked),
      'releaseDelaySeconds', (SELECT json_build_object('min', min(s), 'median', percentile_cont(0.5) WITHIN GROUP (ORDER BY s), 'p95', percentile_cont(0.95) WITHIN GROUP (ORDER BY s), 'max', max(s)) FROM d))`));
  const db = dbCheck();
  const rebookStatus = await post(1, 'STRIPE');
  const res = { scenario: 'expiry', variant, run, at: new Date().toISOString(), expected: { unpaid: UNPAID, releasedRows: UNPAID * NIGHTS, paid: PAID, paidRows: PAID * NIGHTS },
    httpStatuses: statuses, created, stillPendingAtEnd: pending, ...after, rebookReleasedRoomHttpStatus: rebookStatus, db };
  save(join(LT, `results/${variant}/expiry/run${run}.json`), res);
  log(`expiry ${variant} #${run}`, JSON.stringify(res));
}

await up(variant, { windowMinutes: names.includes('expiry') ? 1 : 15 });
sqlFile('reset.sql'); // otherwise warm-up hits rooms booked earlier and only warms the 409 path
// The JVM is still JIT-compiling at first: throughput keeps rising until it is warm.
const warmupSeconds = Number(process.env.WARMUP_SECONDS || 180);
log(`warm-up ${warmupSeconds}s at 100 VUs`); k6('load.js', null, { WARMUP: '1', WARMUP_SECONDS: warmupSeconds });
log('warm-up bookings/s per 10 s:', timeline().join(' '));
for (const run of runs) for (const n of names) await ({ contention, load, expiry })[n](run);
const appLog = compose(['logs', '--no-log-prefix', 'app']);
log('app log lines with ERROR:', appLog.split('\n').filter((l) => / ERROR /.test(l)).length);
