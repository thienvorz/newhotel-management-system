import { execFileSync, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LT = dirname(fileURLToPath(import.meta.url));
export const API = 'http://127.0.0.1:18080';
const SECRET = 'loadtest-only-secret-loadtest-only-secret-loadtest-only-secret-0';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
export const save = (file, data) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
};

export function compose(args, env = {}, files = ['docker-compose.yml']) {
  const r = spawnSync('docker', ['compose', ...files.flatMap((f) => ['-f', join(LT, f)]), ...args],
    { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout;
}
export const sql = (text) => execFileSync('docker',
  ['exec', '-i', 'hre-loadtest-postgres-1', 'psql', '-U', 'hotel', '-d', 'hotel_reservation', '-AtqX', '-v', 'ON_ERROR_STOP=1'],
  { input: text, encoding: 'utf8' }).trim();
export const sqlFile = (f) => sql(readFileSync(join(LT, 'sql', f), 'utf8'));
export const dbCheck = () => JSON.parse(sqlFile('check.sql'));

/** Same format as JwtService (HS512, subject = email). Skips 500 slow BCrypt logins. */
export function token(email, role = 'CUSTOMER') {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = `${b({ alg: 'HS512' })}.${b({ sub: email, role, iat: now, exp: now + 6 * 3600 })}`;
  return `${head}.${createHmac('sha512', SECRET).update(head).digest('base64url')}`;
}

/** Start a fresh app container for `variant`, seed, and wait until healthy. */
export async function up(variant, { windowMinutes = 15 } = {}) {
  log(`starting app variant=${variant} paymentWindow=${windowMinutes}m`);
  compose(['up', '-d', '--wait', 'postgres', 'redis', 'kafka']);
  compose(['rm', '-sf', 'app']);
  compose(['up', '-d', 'app'], { APP_IMAGE: `hre-loadtest:${variant}`, PAYMENT_WINDOW_MINUTES: String(windowMinutes) });
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${API}/actuator/health`)).ok) break; } catch { /* not up yet */ }
    if (i > 120) throw new Error('app did not become healthy:\n' + compose(['logs', '--tail', '40', 'app']));
    await sleep(1000);
  }
  sqlFile('seed.sql');
  save(join(LT, '.tmp', 'tokens.json'), Array.from({ length: 500 }, (_, i) => token(`lt${i + 1}@loadtest.local`)));
}

export function k6(script, out, env = {}) {
  const e = Object.entries({ ...env, ...(out ? { OUT: `/lt/${out}` } : {}) }).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
  if (out) mkdirSync(dirname(join(LT, out)), { recursive: true });
  const r = spawnSync('docker', ['run', '--rm', '--user', '0', '--network', 'hre-loadtest_default', '-v', `${LT}:/lt`,
    'grafana/k6:0.54.0', 'run', '--quiet', ...e, `/lt/k6/${script}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const errors = {};
  for (const m of (r.stderr + r.stdout).matchAll(/UNEXPECTED (\d+ [^"\n]*)/g)) {
    const key = m[1].replace(/\d{3,}/g, 'N'); errors[key] = (errors[key] || 0) + 1;
  }
  if (r.status !== 0) throw new Error(`k6 exit ${r.status}\n${r.stderr.slice(-3000)}`);
  return errors;
}

/** Wait until the app's Kafka consumers caught up, so leftovers do not disturb the next run. */
export async function drainKafka() {
  for (let i = 0; i < 60; i++) {
    const t = await (await fetch(`${API}/actuator/prometheus`)).text();
    const lag = [...t.matchAll(/^kafka_consumer_fetch_manager_records_lag\{.*\} (\S+)$/gm)].reduce((s, m) => s + (Number(m[1]) || 0), 0);
    if (lag === 0) return;
    await sleep(1000);
  }
  log('WARNING: Kafka lag not 0 after 60s');
}
/** Asynchronous payments settle shortly after the HTTP response: wait before judging the DB. */
export async function settle() {
  for (let i = 0; i < 30; i++) {
    if (sql("SELECT count(*) FROM reservations WHERE status = 'PAYMENT_PENDING'") === '0') return;
    await sleep(1000);
  }
  log('WARNING: some payments are still pending after 30s');
}
export async function reset() {
  await drainKafka();
  sqlFile('reset.sql');
  execFileSync('docker', ['exec', 'hre-loadtest-redis-1', 'redis-cli', 'FLUSHALL']);
  await sleep(2000);
}

/** Host CPU busy % over 5 s (all processes, not only Docker). */
async function hostBusy() {
  const snap = () => os.cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y); return [a[0] + c.times.idle, a[1] + t]; }, [0, 0]);
  const a = snap(); await sleep(5000); const b = snap();
  return 100 * (1 - (b[0] - a[0]) / (b[1] - a[1]));
}
/** Other programs (Windows Update, browser) distort throughput: wait (by default up to 5 min) for a quiet host, and record the value either way. */
export async function quietHost(limit = 25, maxChecks = 60) {
  let busy;
  for (let i = 0; i < maxChecks; i++) { busy = await hostBusy(); if (busy < limit) break; if (i % 6 === 0) log(`host busy ${busy.toFixed(0)}%, waiting`); }
  if (busy >= limit) log(`WARNING: host still ${busy.toFixed(0)}% busy`);
  return +busy.toFixed(1);
}
