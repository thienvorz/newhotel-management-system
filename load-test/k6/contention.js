// Scenario 1: 500 VUs, one request each, released together, all for the same room-night.
import { sleep } from 'k6';
import exec from 'k6/execution';
import { Trend } from 'k6/metrics';
import { book, isoDate, tokens } from './common.js';

const VUS = 500;
const startLate = new Trend('start_lateness_ms');
export const options = {
  scenarios: { contention: { executor: 'per-vu-iterations', vus: VUS, iterations: 1, maxDuration: '90s' } },
  summaryTrendStats: ['min', 'med', 'p(95)', 'p(99)', 'max'],
};
export function setup() { return { startAt: Date.now() + 4000 }; }
export default function (data) {
  sleep(Math.max(0, (data.startAt - Date.now()) / 1000));
  startLate.add(Date.now() - data.startAt);
  book(tokens[(exec.vu.idInTest - 1) % tokens.length], 100001, isoDate(30), isoDate(31));
}
export function handleSummary(d) { return { [__ENV.OUT]: JSON.stringify(d, null, 1) }; }
