// Scenario 2: 50 -> 100 -> 200 VUs, no think time. Every VU owns 5 rooms and walks
// forward through dates, so no two requests ever compete for the same room.
import exec from 'k6/execution';
import { book, isoDate, tokens } from './common.js';

const HOLD = Number(__ENV.HOLD || 60);
const stage = (vus, i) => ({ executor: 'constant-vus', vus, duration: `${HOLD}s`, startTime: `${i * (HOLD + 5)}s`, gracefulStop: '5s' });
const warm = __ENV.WARMUP === '1';
export const options = {
  scenarios: warm
    ? { warmup: { executor: 'constant-vus', vus: 100, duration: `${__ENV.WARMUP_SECONDS || 180}s` } }
    : { vus_50: stage(50, 0), vus_100: stage(100, 1), vus_200: stage(200, 2) },
  summaryTrendStats: ['avg', 'min', 'med', 'p(95)', 'p(99)', 'max', 'count'],
  // Always-true thresholds: this is how k6 is told to report per-stage sub-metrics.
  thresholds: warm ? {} : Object.fromEntries(['vus_50', 'vus_100', 'vus_200'].flatMap((s) => [
    [`http_req_duration{scenario:${s}}`, ['max>=0']],
    ...['http_reqs', 'r_200_confirmed', 'r_200_not_confirmed', 'r_409_redis_lock', 'r_409_already_booked', 'r_409_other', 'r_4xx_other', 'r_5xx', 'r_network_error']
      .map((m) => [`${m}{scenario:${s}}`, ['count>=0']]),
  ])),
};
let n = 0;
export default function () {
  const vu = exec.vu.idInTest;
  if (vu > 400) exec.test.abort(`VU id ${vu} would share rooms`);
  const room = 100000 + (vu - 1) * 5 + (n % 5) + 1;
  const day = 2 + Math.floor(n / 5);
  n++;
  book(tokens[vu - 1], room, isoDate(day), isoDate(day + 1));
}
export function handleSummary(d) { return __ENV.OUT ? { [__ENV.OUT]: JSON.stringify(d, null, 1) } : {}; }
