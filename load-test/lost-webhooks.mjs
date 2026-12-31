// Usage: node load-test/lost-webhooks.mjs <variant> <runNo>
// Drops 30% of webhooks and kills the app while payments are in flight, then checks the
// gateway's own ledger against our DB: every charge must have become a booking or a refund.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { API, LT, compose, dbCheck, log, reset, save, sleep, sql, token, up } from './lib.mjs';

const [variant, run = '1'] = process.argv.slice(2);
Object.assign(process.env, { WEBHOOK_LOSS_PERCENT: '30', RECONCILE_AFTER: 'PT10S', RECONCILE_INTERVAL: 'PT5S' });
const WORKERS = 40, KILL_AFTER_MS = 15000;
const redis = (...a) => execFileSync('docker', ['exec', 'hre-loadtest-redis-1', 'redis-cli', '--raw', ...a], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim().split('\n').filter(Boolean);
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

/** Reservations the gateway has charged, from its ledger. */
function charged() {
  const keys = redis('KEYS', 'simulated-gateway:payment:*');
  const out = [];
  for (let i = 0; i < keys.length; i += 200) {
    for (const line of redis('MGET', ...keys.slice(i, i + 200))) {
      const { result, settlesAt } = JSON.parse(line);
      const at = typeof settlesAt === 'number' ? settlesAt * 1000 : Date.parse(settlesAt);
      if (result.outcome === 'SUCCEEDED' && at <= Date.now()) out.push(result.reservationId);
    }
  }
  return out;
}
/** What our DB says about them, as "reservation status/payment status" -> count. */
const ours = (ids) => (ids.length ? JSON.parse(sql(`SELECT coalesce(json_object_agg(k, n), '{}') FROM (SELECT r.status || '/' || p.status k, count(*) n FROM reservations r JOIN payments p ON p.reservation_id = r.id WHERE r.id IN (${ids.join(',')}) GROUP BY 1) t`)) : {});

await up(variant, { windowMinutes: 1 });
await reset();
let stop = false, accepted = 0;
const workers = Array.from({ length: WORKERS }, async (_, w) => {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token(`lt${w + 1}@loadtest.local`)}` };
  for (let n = 0; !stop; n++) {
    try {
      const r = await fetch(`${API}/api/v1/reservations`, { method: 'POST', headers, body: JSON.stringify({
        roomId: 100001 + w * 5 + (n % 5), checkIn: day(2 + Math.floor(n / 5)), checkOut: day(3 + Math.floor(n / 5)), guests: 2, gateway: 'RAZORPAY' }) });
      if (r.ok) accepted++;
    } catch { await sleep(100); } // the app was just killed
  }
});
await sleep(KILL_AFTER_MS);
execFileSync('docker', ['kill', 'hre-loadtest-app-1']); // SIGKILL: no graceful shutdown
stop = true; await Promise.all(workers);
await sleep(1500); // let the gateway settle what it had accepted
const chargedIds = charged();
const atCrash = ours(chargedIds);
log(`killed app: accepted=${accepted}, charged by gateway=${chargedIds.length}, our view:`, JSON.stringify(atCrash));

compose(['start', 'app']);
const t0 = Date.now(); let open = -1;
while (Date.now() - t0 < 240000) {
  open = Number(sql("SELECT count(*) FROM payments p JOIN reservations r ON r.id = p.reservation_id WHERE p.status IN ('INITIATED', 'REFUND_PENDING') OR r.status = 'PAYMENT_PENDING'"));
  if (open === 0) break;
  await sleep(1000);
}
const finalIds = charged(), final = ours(finalIds);
const fine = (final['CONFIRMED/SUCCESS'] ?? 0) + (final['CANCELLED/REFUNDED'] ?? 0);
const appLog = compose(['logs', '--no-log-prefix', 'app']);
const count = (re) => (appLog.match(re) ?? []).length;
const res = { scenario: 'lost-webhooks', variant, run: Number(run), at: new Date().toISOString(), webhookLossPercent: 30, accepted,
  chargedByGateway: finalIds.length, viewAtCrash: atCrash, finalView: final, chargedWithoutBookingOrRefund: finalIds.length - fine,
  webhooksDropped: count(/Simulating a lost webhook/g), settledByReconciliation: count(/Webhook for reservation \d+ never came/g),
  unsettledAtEnd: open, secondsFromRestartToSettled: Math.round((Date.now() - t0) / 1000), db: dbCheck() };
save(join(LT, `results/lost-webhooks/${variant}/run${run}.json`), res);
log(JSON.stringify(res, null, 1));
