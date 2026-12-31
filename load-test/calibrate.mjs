// How long until throughput is flat? Prints bookings/s per 10 s from a cold JVM at 100 VUs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LT, k6, sql, sqlFile, up } from './lib.mjs';
await up('fix'); sqlFile('reset.sql');
k6('load.js', null, { WARMUP: '1', WARMUP_SECONDS: '240' });
const t = JSON.parse(sql(`SELECT json_agg(n / 10.0 ORDER BY b) FROM (SELECT floor(extract(epoch FROM created_at - (SELECT min(created_at) FROM reservations)) / 10) b, count(*) n FROM reservations GROUP BY 1) t`));
writeFileSync(join(LT, 'results/warmup-calibration.json'), JSON.stringify({ vus: 100, bookingsPerSecondBy10s: t }, null, 2) + '\n');
console.log(t.join(' '));
