# CV bullets

Measured on the `fix/booking-transaction` branch. Merge it before using these: on `main`, every booking fails.

- Diagnosed and fixed a Spring transaction self-invocation bug that made every booking fail; verified with 500 simultaneous requests for one room: exactly 1 confirmed, 499 rejected with HTTP 409, no 5xx errors and no double bookings in all 6 runs.
- Load-tested the booking API with k6 at 50–200 virtual users, sustaining a median 214 bookings/s at 200 users (p95 1.7 s, 0% errors) on a single instance on a 4-core laptop with a mocked payment gateway.
- Measured the Redis lock's contribution by disabling it: PostgreSQL alone still prevented double bookings, while the lock eliminated 2–9 HTTP 500s per 500-request burst on dates with no inventory rows yet.

Alternative for the third bullet:

- Verified that the expiry scheduler released all 100 room-nights held by 50 unpaid bookings in each of 3 runs, a median 30 s and at most 61 s after expiry, without affecting paid bookings.

On the `feat/async-payment` branch:

- Moved payment out of the booking transaction to signed, idempotent webhooks: with a simulated gateway that takes 1 s, throughput at 100 virtual users rose from about 10 to 123–131 bookings/s using the same 10-connection pool.
- Built payment reconciliation that survives lost webhooks and crashes: after dropping 30% of webhooks and killing the app mid-payment, all 752 charges in 2 runs ended as confirmed bookings, including 290 the app had not recorded when it died (simulated gateway).

On the `feat/availability-search` branch:

- Rebuilt hotel search over 1M inventory rows: replacing N+1 queries with set-based SQL and a partial index, then adding a Redis cache, raised throughput from about 70 to over 330 searches/s and cut median latency from about 0.7 s to under 0.1 s, while adding the date filtering that was missing.
- Designed a stampede-safe cache (stale-while-revalidate plus a distributed lock): 200 simultaneous identical searches on a cold cache run one database query instead of 200.

On the `feat/flash-sale` branch:

- Built a flash sale with a Redis virtual queue across 3 instances: with 2,000 simulated customers competing for 100 rooms, median latency of ordinary bookings stayed at 17–20 ms, against 3.4–4.1 s without the queue (3 runs each, all on one 4-core laptop).
- Made queue admission leaderless with atomic Lua scripts and an epoch check: no admitted customer was turned away and no room was sold twice in 4 runs, including one in which an instance was killed mid-sale without a failed request.

## Sources

| Number | File |
|---|---|
| Every booking fails on `main` (0 of 500, 6 runs) | [contention-existing](results/main/contention-existing/), [contention-missing](results/main/contention-missing/) |
| 1 confirmed / 499 rejected / no 5xx / no double bookings, 6 runs | [contention-existing](results/fix/contention-existing/), [contention-missing](results/fix/contention-missing/) |
| 214 bookings/s, p95 1.7 s, 0% errors | [run1](results/fix/load/run1.json), [run2](results/fix/load/run2.json), [run3](results/fix/load/run3.json): `stages.vus_200` |
| Lock disabled: no double bookings; 9, 7 and 2 HTTP 500s | [contention-missing](results/nolock/contention-missing/), [contention-existing](results/nolock/contention-existing/) |
| 100 room-nights, median 30 s, at most 61 s | [run1](results/fix/expiry/run1.json), [run2](results/fix/expiry/run2.json), [run3](results/fix/expiry/run3.json) |
| 4-core laptop, single instance | [environment.json](results/environment.json) |
| About 10 vs 123–131 bookings/s | [sync](results/slow-gateway/sync-payment-pool10/), [async](results/slow-gateway/async-payment-pool10/) |
| 752 charges, 290 recovered | [run1](results/lost-webhooks/reconcile/run1.json), [run2](results/lost-webhooks/reconcile/run2.json) |
| Search throughput, latency and stampede | [old](results/search/reconcile-cache-off/), [new, no cache](results/search/search-cache-off/), [new, cached](results/search/search-cache-on/) |
| Flash sale with and without the queue, instance killed | [queue](results/flash-sale/flash-sale-queue/), [no queue](results/flash-sale/flash-sale-direct/), [killed](results/flash-sale/flash-sale-queue-kill/) |

Medians for all scenarios: [SUMMARY.md](results/SUMMARY.md).
