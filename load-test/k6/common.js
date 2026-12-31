import http from 'k6/http';
import { Counter } from 'k6/metrics';

export const BASE = __ENV.BASE_URL || 'http://app:8080';
export const tokens = JSON.parse(open('/lt/.tmp/tokens.json'));

const counters = {
  ok: new Counter('r_200_confirmed'),
  okOther: new Counter('r_200_not_confirmed'),
  lock: new Counter('r_409_redis_lock'),
  booked: new Counter('r_409_already_booked'),
  other409: new Counter('r_409_other'),
  e4: new Counter('r_4xx_other'),
  e5: new Counter('r_5xx'),
  net: new Counter('r_network_error'),
};
let samples = 0;

export function isoDate(offsetDays) {
  return new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
}

export function book(token, roomId, checkIn, checkOut, tags) {
  const res = http.post(`${BASE}/api/v1/reservations`,
    JSON.stringify({ roomId, checkIn, checkOut, guests: 2, gateway: __ENV.GATEWAY || 'STRIPE' }),
    { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, timeout: '60s', tags });
  const body = res.body || '';
  // Asynchronous payment answers PAYMENT_PENDING; the runner checks in the DB that it was confirmed.
  if (res.status === 200) (/"(CONFIRMED|PAYMENT_PENDING)"/.test(body) ? counters.ok : counters.okOther).add(1);
  else if (res.status === 409) {
    if (body.includes('being booked by another')) counters.lock.add(1);
    else if (body.includes('already booked')) counters.booked.add(1);
    else counters.other409.add(1);
  } else if (res.status >= 500) counters.e5.add(1);
  else if (res.status === 0) counters.net.add(1);
  else counters.e4.add(1);
  if (![200, 409].includes(res.status) && samples++ < 3) {
    let m = res.error || body;
    try { m = JSON.parse(body).message; } catch (e) { /* keep raw */ }
    console.error(`UNEXPECTED ${res.status} ${String(m).replace(/\s+/g, ' ').slice(0, 160)}`);
  }
  return res;
}
