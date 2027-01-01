// Usage: node load-test/flash-sale.mjs <variant> <queue|direct> <runs, e.g. 1,2,3k>
// 2000 customers want 100 rooms within 60 s, on three app instances behind nginx (see k6/flash-sale.js).
// "3k" is run 3 with one instance killed 10 s into the sale. CROWD=4000 changes the number of customers (at most 4500).
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { API, LT, compose, dbCheck, log, quietHost, save, sleep, sql, sqlFile, token } from './lib.mjs';

const [variant, mode, runs = '1'] = process.argv.slice(2);
if (!['queue', 'direct'].includes(mode)) throw new Error('mode is queue or direct');
const ROOMS = 100, LEAD = 40, OPEN = 60, CROWD = Number(process.env.CROWD || 2000);
const FILES = ['docker-compose.yml', 'docker-compose.cluster.yml'];
const ENV = { APP_IMAGE: `hre-loadtest:${variant}`, QUEUE_ENABLED: String(mode === 'queue') };
const admin = { 'Content-Type': 'application/json', Authorization: `Bearer ${token('admin@loadtest.local', 'ADMIN')}` };
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const apps = () => compose(['ps', '-q', 'app'], ENV, FILES).trim().split('\n');

async function upCluster() {
  log(`starting 3 instances, variant=${variant} mode=${mode}`);
  compose(['up', '-d', '--wait', 'postgres', 'redis', 'kafka'], ENV, FILES);
  compose(['rm', '-sf', 'app', 'nginx'], ENV, FILES);
  compose(['up', '-d', 'app', 'nginx'], ENV, FILES);
  for (const id of apps()) {
    for (let i = 0; ; i++) {
      const r = spawnSync('docker', ['exec', id, 'curl', '-sf', 'http://localhost:8080/actuator/health']);
      if (r.status === 0) break;
      if (i > 180) throw new Error('app did not become healthy:\n' + compose(['logs', '--tail', '40', 'app'], ENV, FILES));
      await sleep(1000);
    }
  }
  sqlFile('seed.sql');
  sqlFile('seed-flash.sql');
  save(join(LT, '.tmp', 'flash-tokens.json'), Array.from({ length: 5000 }, (_, i) => token(`lt${i + 1}@loadtest.local`)));
}

async function createSale(crowd, open) {
  sqlFile('reset.sql');
  sql('DELETE FROM flash_sales');
  spawnSync('docker', ['exec', 'hre-loadtest-redis-1', 'redis-cli', 'FLUSHALL']);
  const startsAt = Date.now() + LEAD * 1000, endsAt = startsAt + open * 1000;
  const res = await fetch(`${API}/api/v1/manager/hotels/1/flash-sales`, { method: 'POST', headers: admin, body: JSON.stringify({
    name: 'Load test', roomIds: Array.from({ length: ROOMS }, (_, i) => 101901 + i), checkIn: day(30), checkOut: day(31), price: 500,
    startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString() }) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const sale = { id: (await res.json()).id, startsAt, endsAt, crowd, seconds: LEAD + open };
  save(join(LT, '.tmp', 'sale.json'), sale);
  return sale;
}

/** k6 in the background, as the database is watched meanwhile. */
function crowd(out) {
  mkdirSync(dirname(join(LT, out)), { recursive: true });
  const p = spawn('docker', ['run', '--rm', '--user', '0', '--network', 'hre-loadtest_default', '-v', `${LT}:/lt`,
    'grafana/k6:0.54.0', 'run', '--quiet', '-e', `MODE=${mode}`, '-e', `OUT=/lt/${out}`, '/lt/k6/flash-sale.js']);
  let text = '';
  p.stdout.on('data', (d) => { text += d; }); p.stderr.on('data', (d) => { text += d; });
  return new Promise((ok, ko) => p.on('close', (c) => c === 0 ? ok(text) : ko(new Error(text.slice(-3000)))));
}
const until = (t) => sleep(Math.max(0, t - Date.now()));
const commits = () => Number(sql("SELECT xact_commit FROM pg_stat_database WHERE datname = 'hotel_reservation'"));
const cpu = () => Object.fromEntries(spawnSync('docker', ['stats', '--no-stream', '--format', '{{.Name}} {{.CPUPerc}}'], { encoding: 'utf8' }).stdout.trim().split('\n')
  .filter((l) => l.startsWith('hre-loadtest-')).map((l) => l.replace('hre-loadtest-', '').replace('%', '').split(' ')).map(([n, c]) => [n, Number(c)]));

/** Seconds each JVM has spent compiling. Until this levels off, three of them take most of the CPU. */
const compiled = () => apps().map((id) => {
  const text = spawnSync('docker', ['exec', id, 'curl', '-s', 'http://localhost:8080/actuator/prometheus'], { encoding: 'utf8' }).stdout;
  return Number(/^jvm_compilation_time_ms_total\{.*\} (\S+)$/m.exec(text)[1]) / 1000;
});

await upCluster();
for (let i = 1, before = compiled(); i <= 10; i++) {
  await createSale(CROWD, 30);
  await crowd('.tmp/warmup.k6.json');
  const now = compiled(), spent = Math.max(...now.map((t, j) => t - before[j]));
  log(`warm-up sale ${i}: up to ${spent.toFixed(0)} s of compiling per instance`);
  if (spent < 8) break;
  before = now;
}

for (const spec of runs.split(',')) {
  const run = spec.replace('k', ''), kill = spec !== run;
  const hostBusyBeforePct = await quietHost(25, 6);
  const dir = `results/flash-sale/${variant}-${mode}${CROWD === 2000 ? '' : `-${CROWD}`}${kill ? '-kill' : ''}`;
  const sale = await createSale(CROWD, OPEN);
  const done = crowd(`${dir}/run${run}.k6.json`);
  done.catch(() => {});
  await until(sale.startsAt);
  const before = commits(), t0 = Date.now();
  let victim = null;
  if (kill) { await until(sale.startsAt + 10000); victim = apps()[1]; spawnSync('docker', ['kill', victim]); log('killed one of three instances'); }
  await until(sale.startsAt + 20000);
  const cpuPct = cpu();
  await until(sale.endsAt - 2000);
  const commitsPerSecond = Math.round((commits() - before) / ((Date.now() - t0) / 1000));
  const text = await done;
  await sleep(5000); // the last payments
  if (victim) spawnSync('docker', ['start', victim]);

  const m = JSON.parse(readFileSync(join(LT, `${dir}/run${run}.k6.json`))).metrics;
  const n = (k) => m[k]?.values.count ?? 0;
  const t = (k) => { const v = m[k]?.values; return v && { p50: Math.round(v.med), p95: Math.round(v['p(95)']), max: Math.round(v.max), count: v.count }; };
  const db = { ...dbCheck(), ...JSON.parse(sql(`SELECT json_build_object(
      'saleRoomsSold', count(*) FILTER (WHERE status <> 'CANCELLED'), 'saleRoomsPaid', count(*) FILTER (WHERE status = 'CONFIRMED'),
      'saleRoomsCancelled', count(*) FILTER (WHERE status = 'CANCELLED'),
      'customersWithTwoRooms', (SELECT count(*) FROM (SELECT 1 FROM reservations WHERE flash_sale_id = ${sale.id} AND status <> 'CANCELLED' GROUP BY customer_id HAVING count(*) > 1) x))
      FROM reservations WHERE flash_sale_id = ${sale.id}`)) };
  const res = { scenario: 'flash-sale', variant, mode, killedInstance: !!kill, instances: 3, crowd: CROWD, rooms: ROOMS, run: Number(run), at: new Date().toISOString(), hostBusyBeforePct,
    ordinaryBookingMs: t('ordinary_booking_ms'), ordinaryFailed: n('ordinary_failed'), crowdRequests: n('crowd_requests'), crowdRequestMs: t('crowd_request_ms'), crowdErrors: n('crowd_errors'),
    roomAfterMs: t('room_after_ms'), bought: n('bought'), gaveBack: n('gave_back'), admittedButNoRoom: n('admitted_but_no_room'), dbCommitsPerSecond: commitsPerSecond, cpuPct, db,
    unexpected: [...new Set([...text.matchAll(/UNEXPECTED ([^"\n]*)/g)].map((x) => x[1]))].slice(0, 5) };
  save(join(LT, `${dir}/run${run}.json`), res);
  log(`${mode}${kill ? ' kill' : ''} #${run} (host ${hostBusyBeforePct}% busy before): ordinary p50=${res.ordinaryBookingMs.p50} p95=${res.ordinaryBookingMs.p95} ms failed=${res.ordinaryFailed}/${res.ordinaryBookingMs.count}`,
    `| crowd ${res.crowdRequests} requests p95=${res.crowdRequestMs.p95} ms errors=${res.crowdErrors} | sold=${db.saleRoomsSold}/${ROOMS} paid=${db.saleRoomsPaid} returned=${db.saleRoomsCancelled} turnedAway=${res.admittedButNoRoom}`,
    `twoRooms=${db.customersWithTwoRooms} doubleBooked=${db.doubleBookedRoomNights} | commits/s=${commitsPerSecond} | cpu`, JSON.stringify(cpuPct), res.unexpected.join('; '));
}
