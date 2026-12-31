// 50 VUs searching without think time. 35% look in Bengaluru (200 hotels), 60% in one of 49
// smaller cities (about 37 hotels each), 5% everywhere. Stays start in 1-14 days and last 1-3 nights.
import http from 'k6/http';
import { check } from 'k6';
import { BASE, isoDate } from './common.js';

export const options = {
  scenarios: { search: { executor: 'constant-vus', vus: 50, duration: `${__ENV.HOLD || 30}s`, gracefulStop: '30s' } },
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max', 'count'],
};
const int = (n) => Math.floor(Math.random() * n);
export default function () {
  const dice = Math.random();
  const city = dice < 0.35 ? 'Bengaluru' : dice < 0.95 ? `City ${int(49)}` : null;
  const start = 1 + int(14);
  const res = http.post(`${BASE}/api/v1/hotels/search`,
    JSON.stringify({ city, checkIn: isoDate(start), checkOut: isoDate(start + 1 + int(3)) }),
    { headers: { 'Content-Type': 'application/json' }, timeout: '60s' });
  check(res, { ok: (r) => r.status === 200 });
}
export function handleSummary(d) { return __ENV.OUT ? { [__ENV.OUT]: JSON.stringify(d, null, 1) } : {}; }
