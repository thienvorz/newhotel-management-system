// Scenario 6: a crowd wants the rooms of one flash sale while ordinary customers keep booking.
// MODE=queue:  join the queue before the start, ask for the place when told to, buy when admitted.
// MODE=direct: no queue. Everybody tries to buy at the start and again every 3 s, as people do when
//              rooms come back. Needs an app with app.flash-sale.queue-enabled=false.
// One buyer in five cancels instead of paying, so rooms do come back.
import http from 'k6/http';
import { sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';

const BASE = 'http://nginx';
const sale = JSON.parse(open('/lt/.tmp/sale.json')); // { id, startsAt, endsAt, crowd, seconds }
const tokens = new SharedArray('tokens', () => JSON.parse(open('/lt/.tmp/flash-tokens.json')));
const ORDINARY = 500; // the first 500 customers book ordinary rooms, the rest are the crowd

const ordinaryMs = new Trend('ordinary_booking_ms', true);
const ordinaryFailed = new Counter('ordinary_failed');
const crowdMs = new Trend('crowd_request_ms', true);
const crowdRequests = new Counter('crowd_requests');
const roomAfterMs = new Trend('room_after_ms', true); // from the start of the sale
const bought = new Counter('bought');
const gaveBack = new Counter('gave_back');
const turnedAway = new Counter('admitted_but_no_room');
const errors = new Counter('crowd_errors');

export const options = {
  scenarios: {
    ordinary: { executor: 'constant-arrival-rate', exec: 'ordinary', rate: 20, timeUnit: '1s', duration: `${sale.seconds}s`, preAllocatedVUs: 50, maxVUs: 400 },
    crowd: { executor: 'per-vu-iterations', exec: 'crowd', vus: sale.crowd, iterations: 1, maxDuration: `${sale.seconds + 30}s` },
  },
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max', 'count'],
};

const params = (token) => ({ headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, timeout: '60s' });
const open_ = () => Date.now() < sale.endsAt;
const night = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

export function ordinary() {
  const i = exec.scenario.iterationInTest;
  const during = Date.now() >= sale.startsAt && open_();
  const res = http.post(`${BASE}/api/v1/reservations`, JSON.stringify({
    roomId: 100001 + (i % 1900), checkIn: night(2 + Math.floor(i / 1900)), checkOut: night(3 + Math.floor(i / 1900)), guests: 2, gateway: 'STRIPE',
  }), params(tokens[i % ORDINARY]));
  if (!during) return;
  ordinaryMs.add(res.timings.duration);
  if (res.status !== 200) ordinaryFailed.add(1);
}

function call(method, url, body, p) {
  const res = http.request(method, `${BASE}/api/v1/flash-sales/${sale.id}${url}`, body, p);
  crowdRequests.add(1);
  if (Date.now() >= sale.startsAt) crowdMs.add(res.timings.duration);
  if (res.status === 0 || res.status >= 500) errors.add(1);
  return res;
}

export function crowd() {
  const me = params(tokens[ORDINARY + exec.scenario.iterationInTest]);
  const sleepUntil = (t) => sleep(Math.max(0, t - Date.now()) / 1000);
  if (__ENV.MODE === 'queue') {
    sleepUntil(sale.startsAt - 20000 + Math.random() * 19000);
    queue(me);
  } else {
    sleepUntil(sale.startsAt + Math.random() * 1000);
    while (open_() && !buy(me)) sleep(2.5 + Math.random());
  }
}

function queue(me) {
  let ticket = null;
  while (open_()) {
    const res = ticket ? call('GET', `/queue/${ticket}`, null, { timeout: '60s' }) : call('POST', '/queue', null, me);
    if (res.status === 409) return;             // over
    if (res.status === 404) ticket = null;      // lost the place: join again
    if (res.status !== 200) { sleep(2); continue; }
    const status = res.json();
    ticket = status.ticket;
    if (status.state === 'ADMITTED') {
      sleep(1 + Math.random() * 2);             // choosing a payment method
      while (open_()) {
        const r = buy(me);
        if (r) return;
        sleep(1);
      }
    }
    sleep(status.pollAfterSeconds);
  }
}

function buy(me) {
  const res = call('POST', '/reservations', '{"guests":2,"gateway":"STRIPE"}', me);
  if (res.status !== 200) {
    if (__ENV.MODE === 'queue' && res.status === 409 && open_()) { turnedAway.add(1); console.error(`UNEXPECTED 409 ${res.json('message')}`); }
    return false;
  }
  bought.add(1);
  roomAfterMs.add(Date.now() - sale.startsAt);
  if (Math.random() < 0.2) {
    sleep(3);
    if (http.post(`${BASE}/api/v1/reservations/${res.json('id')}/cancel`, null, me).status === 200) gaveBack.add(1);
  }
  return true;
}

export function handleSummary(d) { return { [__ENV.OUT]: JSON.stringify(d, null, 1) }; }
