// Scenario 5: 100 VUs, no think time, every VU books its own rooms (no contention).
// GATEWAY=RAZORPAY answers after a fixed delay, so this shows what waiting on payment costs.
import exec from 'k6/execution';
import { book, isoDate, tokens } from './common.js';

export const options = {
  scenarios: { slow: { executor: 'constant-vus', vus: 100, duration: `${__ENV.HOLD || 40}s`, gracefulStop: '45s' } },
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max', 'count'],
};
let n = 0;
export default function () {
  const vu = exec.vu.idInTest;
  const room = 100000 + (vu - 1) * 5 + (n % 5) + 1;
  const day = 2 + Math.floor(n / 5);
  n++;
  book(tokens[vu - 1], room, isoDate(day), isoDate(day + 1));
}
export function handleSummary(d) { return __ENV.OUT ? { [__ENV.OUT]: JSON.stringify(d, null, 1) } : {}; }
