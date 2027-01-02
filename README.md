# High-Concurrency Hotel Reservation Engine

An enterprise-grade, event-driven hotel booking backend in the spirit of Booking.com / Airbnb / Expedia. Built to demonstrate advanced **Java 21 + Spring Boot 3**, distributed concurrency control, Redis, Kafka, Docker, and clean system design.

> The centerpiece is a **concurrency-safe reservation engine** that prevents double booking under thousands of simultaneous requests using four layered strategies (Redis distributed lock -> pessimistic DB lock -> optimistic versioning + retry -> DB unique constraint).

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Language / Framework | Java 21, Spring Boot 3.3 |
| Security | Spring Security, JWT (access + refresh), BCrypt, method-level `@PreAuthorize` |
| Persistence | Spring Data JPA, Hibernate, PostgreSQL, Flyway |
| Caching / Locking | Redis (cache, distributed lock, flash sale queue) |
| Messaging | Apache Kafka (event-driven) |
| Photos | S3-compatible object storage (AWS SDK v2; VersityGW in Docker Compose) |
| Mapping / Boilerplate | MapStruct, Lombok |
| Docs | springdoc OpenAPI / Swagger UI |
| Testing | JUnit 5, Mockito, Testcontainers |
| Observability | Actuator, Micrometer, Prometheus, Grafana |
| Build / Run | Maven, Docker, Docker Compose |

---

## Architecture (Layered + Clean)

```
controller  ->  service  ->  repository  ->  PostgreSQL
                   |
                   +--> lock (Redis distributed lock)
                   +--> payment (Strategy + Factory)
                   +--> event  (Kafka producer)  --> consumers (analytics, notifications)
                   +--> notification (Observer: Email / SMS)
```

### Design patterns used
- **DTO + Mapper (MapStruct)** — no entity leaks across the API boundary
- **Repository / Service layer** — clean separation of concerns
- **Builder** — entity + DTO construction (Lombok `@Builder`)
- **Factory** — `PaymentGatewayFactory` resolves a gateway strategy
- **Strategy** — `PaymentGatewayStrategy` (Razorpay / Stripe / PayPal)
- **Observer** — `NotificationService` fans out to Email/SMS channels
- **SOLID** throughout (single-responsibility services, DI, interface segregation)

---

## The Concurrency Engine (core)

Double booking is prevented with **defense in depth**. Each layer catches races the previous one can miss:

1. **Redis distributed lock** (`DistributedLockService`) — cluster-wide mutex per room, acquired *before* the DB transaction. `SET NX PX` for atomic acquire-with-TTL; Lua compare-and-delete for safe release. Sheds contention early across all app instances.
2. **Pessimistic DB lock** (`SELECT ... FOR UPDATE` on the exact `room_inventory` rows) — hard serialization at the source of truth for the contended (room, date) rows.
3. **Optimistic locking** (`@Version` on inventory + reservation) **+ bounded retry** — for lower-contention updates without holding row locks.
4. **Unique constraint** `(room_id, stay_date)` — the final DB backstop. Correctness never depends on app timing alone.

If Redis is down, booking continues on the last three layers, and cached reads go to the database.

Transaction isolation is **READ_COMMITTED**, with strong locking scoped only to contended rows (not full SERIALIZABLE) to preserve throughput. See `ReservationService` for heavily-commented rationale on each strategy.

### Reservation lifecycle

```
PAYMENT_PENDING --(paid)--> CONFIRMED --(guest arrives)--> CHECKED_IN --(guest leaves)--> CHECKED_OUT
       |                        |
       |                        +--(customer cancels)--> CANCELLED + refund
       |
       +--(payment fails / window expires / customer cancels)--> CANCELLED  (inventory released)
```

`POST /reservations` applies the same rules as search: the room must be in use, its hotel active, the guests must fit, and a stay is 1 to 30 nights.

It only holds the room and returns `PAYMENT_PENDING`; no lock or DB connection waits for the gateway. The outcome arrives on `POST /payments/webhook`:

- **Forged or replayed**: rejected unless signed (HMAC-SHA256 over timestamp + body, 5-minute window)
- **Delivered twice**: the event id is stored in the same transaction as the change, so repeats do nothing
- **Racing with expiry or cancellation**: all three lock the reservation row first, so each sees the other's result
- **Paid too late**: the payment becomes `REFUND_PENDING` and a job retries the refund until the gateway accepts it
- **Never arrives**: a job asks the gateway about payments still open after 2 minutes, backing off to once an hour; expiry also asks before releasing a room
- **Customer submits twice**: the same `Idempotency-Key` returns the same reservation
- **Price changed meanwhile**: send `expectedTotal`, the price the customer saw, and the booking fails instead of charging a different one
- **Cancelled after paying**: refunded in full, but only before the check-in day
- **Partly paid with points**: they are taken in the transaction that holds the room and come back in the one that releases it, see [Loyalty points](#loyalty-points)

Gateways are simulated: they settle after a second and call the webhook over real HTTP.

A scheduler (`ReservationScheduler`) reclaims inventory from `PAYMENT_PENDING` reservations that blow past their payment window, and emits daily occupancy/revenue reports.

---

## Flash sales

A manager puts identical rooms of a hotel on sale for one stay, at a fixed price, between two moments. Far more customers than rooms may arrive in the same second, so they pass through a queue first:

```
POST /flash-sales/{id}/queue            join, from 10 minutes before the start; returns a ticket
GET  /flash-sales/{id}/queue/{ticket}   LOBBY -> WAITING (n ahead) -> ADMITTED; ask again after pollAfterSeconds
POST /flash-sales/{id}/reservations     buy within 2 minutes, then pay within 5
```

- **Let in means there is a room**: at most as many customers are let in as rooms are left, 50 at a time. Turns are counted before rooms, so a purchase in between makes the count too low, never too high.
- **Early arrivals gain nothing**: places of those who join before the start are drawn at random, later ones are first come, first served.
- **Waiting costs the database nothing**: asking for a place runs one Redis script, without looking up the user. The server tells customers further back to ask less often.
- **Rooms come back**: if a payment fails or a customer cancels while the sale is open, the next in line gets the room. Customers silent for 45 seconds lose their place.
- **No leader among instances**: each one admits customers twice a second. An epoch number, checked in the same Redis script, discards a decision based on an outdated count.
- **Never oversold, even if the queue is wrong**: each purchase locks a different room (`FOR UPDATE SKIP LOCKED`), and a partial unique index allows one room per customer and sale.
- **If Redis is down**, sales pause with a `503` and ordinary bookings go on. If its data is lost, customers join again; rooms already sold are safe.

A sale's nights are marked booked in `room_inventory` when it is created, so search and ordinary bookings skip them without knowing about sales. Unsold ones are released within about a minute after it ends.

With 2,000 customers after 100 rooms on three instances, ordinary bookings took a median of 17-20 ms with the queue and 3.4-4.1 s without it. All 100 rooms were sold either way, none twice. See [`load-test/`](load-test/README.md) for the setup and its limits.

---

## Hotel management

Managers reach only their own hotels, admins all of them.

| Endpoint | Purpose |
|----------|---------|
| `GET /manager/hotels` | Hotels you manage; with `closed=true` those that are closed |
| `GET /manager/hotels/{id}` | One of them, open or closed, never from the cache |
| `PUT /hotels/{id}` | Change its details: phone number, check-in and check-out time and house rules are optional |
| `DELETE /hotels/{id}`, `POST /manager/hotels/{id}/reopen` | Close it, or open it again. Its bookings stay, and a flash sale that has not ended goes on |
| `POST /hotels/{id}/photos`, `DELETE /hotels/{id}/photos/{photoId}` | Add a photo, at most 20 per hotel, or remove one |
| `PUT /hotels/{id}/photos/order` | Put the photos in order; the first is the cover, which the search shows |
| `PUT /hotels/{id}/rooms/{roomId}` | Change a room; reservations already made keep their price |
| `PUT /hotels/{id}/rooms/{roomId}/status` | `MAINTENANCE` or `OUT_OF_SERVICE` stops new bookings, `AVAILABLE` resumes them |
| `GET /manager/hotels/{id}/reservations` | Stays in a period (`from`, `to`, `status`), today by default |
| `POST /manager/hotels/{id}/reservations/{reservationId}/check-in` | Any day of a paid stay |
| `POST /manager/hotels/{id}/reservations/{reservationId}/check-out` | Nights left go back on sale, without a refund |
| `POST /manager/hotels/{id}/flash-sales` | Put rooms on flash sale; refused if any of them is booked in that period |
| `GET /manager/hotels/{id}/flash-sales` | The hotel's sales and rooms left |
| `DELETE /manager/hotels/{id}/flash-sales/{saleId}` | End a sale now; rooms already bought stay bought |

**Nobody overwrites anybody.** Hotels, rooms and the order of photos have a version. A change names the one it started from and gets `409` if someone has saved since. Two saves at the same moment are told apart too, by Hibernate's `@Version` for hotels and rooms and by a row lock for photos. Photos have a version of their own, so adding one doesn't get in the way of someone editing the house rules.

**The limit of 20 photos holds for uploads at the same time**: each one locks the hotel's row before it counts. Every photo is a request of its own, so one that is refused doesn't affect the others.

A partial unique index allows one checked-in reservation per room, so two guests can't be given the same room even if the desk clicks twice at once.

---

## Reviews

| Endpoint | Purpose |
|----------|---------|
| `GET /hotels/{id}/rating` | Average, number of reviews and how many gave each rating, for anyone |
| `GET /hotels/{id}/reviews` | Newest first, for anyone; send `next` as `before` to read on |
| `GET`, `POST`, `PUT`, `DELETE /reservations/{id}/review` | Your own review of a stay: 1 to 5 and a text |
| `GET /manager/hotels/{id}/reviews`, `.../rating` | The same for the hotel, hidden reviews included |
| `PUT /manager/hotels/{id}/reviews/{reviewId}/reply` | The hotel's one reply, which can be changed |
| `PUT`, `DELETE /admin/reviews/{id}/hidden` | Hide a review, with a reason, or show it again |

Guests can review a stay from check-out until 90 days after the check-out date, and change the review until the hotel replies. Deleting is possible at any time but final, or a guest could get around an admin by deleting a hidden review and writing it again.

- **One review per stay**: a unique constraint decides, so of two sent at once one gets a `409`.
- **The numbers stay right**: how many gave each rating is kept in `hotel_ratings` and changed in the same transaction as the review. The review is locked first, so what it adds can't change halfway, and the database does the adding, so simultaneous reviews don't overwrite each other.
- **A review is not a change to the hotel**: the numbers are in a table of their own, so the hotel's `version` stays as it is and a manager who is editing gets no `409`.
- **Few reviews don't win**: `sort=guestRating,desc` orders by a Bayesian average, as if every hotel had ten more reviews of 3.5. A single 5 (3.64) stays behind 200 reviews of 4.8 (4.74), and hotels without reviews (3.5) stand above those guests disliked. Shown and filtered (`minGuestRating`) is the real average.
- **Not the star rating**: `starRating` is the class of the hotel, `guestRating` what guests think.
- **Nothing twice, nothing missing**: reading on starts from the last id, not from a page number, so new reviews don't shift the list.
- **Seen at once**: the hotel's page reads reviews and rating from the database. Only the search may show a rating that is up to a minute old.
- **Private**: anyone sees "Jane C.", never the full name, email address, phone number or booking.

---

## Loyalty points

Customers earn points at check-out and can pay for up to 50% of a later booking with them. 100 points are worth $1, so a point is exactly one cent.

| Tier | Paid for stays that ended in the last 12 months | Points per $1 |
|------|------|------|
| Member | from $0 | 5 |
| Silver | from $1,000 | 6 |
| Gold | from $3,000 | 8 |

| Endpoint | Purpose |
|----------|---------|
| `GET /me/points` | Your balance, tier and the rules |
| `GET /me/points/history` | What changed it, newest first; send `next` as `before` to read on |
| `POST /reservations` with `points` | Pay for part of a booking with points |
| `GET /admin/points?email=` | A customer's balance |
| `GET /admin/points/{customerId}/history` | The same history, with the admins who made corrections |
| `POST /admin/points/{customerId}/adjustments` | Add or take away up to 100,000 points, with a reason and an `Idempotency-Key` |

- **A ledger, not a number**: every change is a row in `points_ledger`, and a trigger adds it to the balance. The database refuses to change or delete a row, or to touch the balance in any other way. A mistake is corrected by another row.
- **Never below zero**: bookings that use points at the same time wait for the customer's row in `points_accounts`, so the second sees what the first left. A `CHECK` backs that up.
- **Spent with the room or not at all**: points are taken in the transaction that holds the room.
- **Back exactly once**: a failed payment, the deadline and the customer may all end a booking in the same moment. Each locks the reservation first, and only the first finds it still open. A unique constraint on `(reservation_id, type)` backs that up, and also lets a stay earn points only once.
- **Paid too late**: the money is refunded. The points came back when the booking expired and don't come back again.
- **No deadlocks**: everything locks in the same order: reservation, `room_inventory`, `points_accounts`.
- **The price stays the price**: `totalAmount` is what the stay costs, `amountDue` is what the gateway charges and refunds. Revenue counts money only. Managers see how much of a booking was paid with points.
- **The server decides**: it works out the limit and the discount from its own price. Using more than allowed or more than there are gives a `422`.
- **Flash sales** take no points, but earn them.

Stays that ended before this feature earn nothing. Points don't expire.

---

## Accounts and sessions

- **Refresh tokens work once**: each refresh returns a new one. If an old one is used again it was copied, so every session of that user ends.
- **Changing the password** (`PUT /me/password`) ends every other session at once and returns new tokens for this device. Access tokens carry a number that is stored with the user and raised by the change, so no list of revoked tokens is needed. Wrong guesses at the current password count as failed logins.
- **Logout** (`POST /auth/logout`) deletes the refresh token. The access token still works until it expires, at most 15 minutes.
- **Disabled accounts** are locked out at once, even with a valid token.
- **Failed logins** are limited per 15 minutes: 5 per account and address, 50 per address, 100 per account. Further attempts get `429` with `Retry-After`.
- **Health and metrics** are on port 8081 without a login, so never expose that port.
- **Unexpected errors** return a generic message; the details are only in the log.

---

## Profiles and photos

| Endpoint | Purpose |
|----------|---------|
| `GET /me`, `PUT /me` | Name and phone number |
| `PUT /me/photo`, `DELETE /me/photo` | Upload (JPEG, PNG or WebP, at most 10 MB) or remove the photo |
| `GET /images/{id}/{width}.jpg` | A photo in one of its widths |

Profile photos are cut to a square, 96 and 256 pixels wide. Hotel photos keep their proportions and are stored 480, 960 and at most 1600 pixels wide; small ones are never enlarged. The API names the widths of each, so that the browser picks the file that fits the screen (`srcset`).

- **Uploads are not trusted**: the content decides the type, not the name. Photos over 50 megapixels are refused from the header alone, because a few kilobytes can claim to hold gigabytes of pixels.
- **Only pixels are kept**: each photo is drawn anew as JPEG, turned upright first. GPS position, camera data and anything hidden in the file are gone.
- **Memory is shared by pixels**: large photos are decoded with pixels skipped, and all decoding at one moment shares a budget of 50 megapixels per instance.
- **Any instance serves any photo**: they are in object storage, not on a local disk. The bucket stays private.
- **Cached forever**: a new photo gets a new id, so browsers never ask twice.
- **Nothing is left behind**: a photo is recorded in the database before it is stored. An hourly job deletes those older than an hour that no user and no hotel refers to.
- **If the storage is down**, photos fail with a `503` and everything else goes on.

Any S3 service works: set `IMAGE_STORAGE_ENDPOINT`, `IMAGE_STORAGE_REGION`, `IMAGE_STORAGE_ACCESS_KEY`, `IMAGE_STORAGE_SECRET_KEY` and `IMAGE_STORAGE_BUCKET`.

---

## Availability search and caching

`POST /hotels/search` returns only hotels with a room free on every night of the stay, with the lowest price and room count. One SQL query finds and pages the hotels, two more load cover photos and amenities, however many hotels are on the page.

Results are cached in Redis by `StampedeSafeCache`:

- **Fresh (under 20 s)**: served from Redis
- **Stale (20-60 s)**: served at once while a single request reloads it in the background
- **Missing**: a single request runs the query and the others wait for its result, across all instances
- **Redis down**: requests go straight to the database

A search may therefore show a room that was just taken. That is a deliberate trade-off: booking never reads the cache and always checks the inventory rows.

The keys carry a version number, raised whenever the cached content changes shape. So entries written by the previous release are left to expire instead of being read by code that doesn't understand them.

---

## Kafka events

| Event | Topic | Consumed by |
|-------|-------|-------------|
| ReservationCreated | `reservation.created` | notifications |
| ReservationConfirmed | `reservation.confirmed` | analytics |
| ReservationCancelled | `reservation.cancelled` | analytics, notifications |
| PaymentCompleted | `payment.completed` | notifications |
| PaymentFailed | `payment.failed` | (extendable) |
| InventoryUpdated | `inventory.updated` | analytics |

---

## Getting started

### Create the secrets (once)

The app does not start without them: whoever knows them can sign in as an admin or confirm unpaid bookings. In bash (Git Bash on Windows):

```bash
printf 'JWT_SECRET=%s\nPAYMENT_WEBHOOK_SECRET=%s\nDEMO_ACCOUNTS=true\n' \
  "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
```

### Run everything with Docker Compose

```bash
docker compose up --build
```

This starts Postgres, Redis, the photo storage, Zookeeper, Kafka, Prometheus, Grafana, and the app.

| Service | URL |
|---------|-----|
| API | http://localhost:8080 |
| Swagger UI | http://localhost:8080/swagger-ui.html |
| Actuator health | http://localhost:8081/actuator/health (this machine only) |
| Prometheus | http://localhost:9090 |
| Grafana | http://localhost:3000 (admin/admin) |

### Run locally (infra in Docker, app in IDE)

```bash
docker compose up postgres redis image-storage kafka zookeeper
mvn spring-boot:run
```

### Seeded accounts (password: `password123`)

They can sign in only when `.env` has `DEMO_ACCOUNTS=true`. Without it, create the first admin by registering an account and then running `UPDATE users SET role = 'ADMIN' WHERE email = '...'`.

| Role | Email |
|------|-------|
| ADMIN | admin@hotel.com |
| HOTEL_MANAGER | manager@hotel.com |
| CUSTOMER | customer@hotel.com |

---

## API quick tour

```bash
# 1. Login
curl -X POST localhost:8080/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"customer@hotel.com","password":"password123"}'

# 2. Book a room (use the returned accessToken)
curl -X POST localhost:8080/api/v1/reservations \
  -H 'Authorization: Bearer <TOKEN>' -H 'Content-Type: application/json' \
  -H "Idempotency-Key: $(uuidgen)" \
  -d '{"roomId":1,"checkIn":"2026-08-01","checkOut":"2026-08-03","guests":2,"gateway":"STRIPE"}'
```

A Postman collection lives in [`docs/postman_collection.json`](docs/postman_collection.json).

---

## Testing

```bash
mvn test
```

- **Unit**: `PointsTest`, `GuestNameTest`, `ImageProcessorTest`, `JwtServiceTest`, `PaymentGatewayFactoryTest`
- **Integration**: `LoyaltyTest`, `ReviewTest`, `HotelInfoTest`, `HotelPhotosTest`, `ProfileTest`, `FlashSaleTest`, `ManagerApiTest`, `AuthSecurityTest`, `ActuatorExposureTest`, `InvalidDataTest`, `RedisOutageTest`, `AdminDashboardTest`, `BookingValidationTest`, `PaymentFlowTest`, `HotelSearchTest`, `StampedeSafeCacheTest`, `AuthControllerTest`, `HotelAuthorizationTest` (Testcontainers Postgres, Redis and S3 storage)
- **Concurrency**: `ReservationConcurrencyTest` fires 20 simultaneous bookings at one room/date range and asserts exactly one gets the room, the rest are rejected as unavailable, and the database agrees; `ReviewTest` writes, changes, hides and deletes reviews all at once and compares the hotel's rating with the reviews that are left; `LoyaltyTest` spends, returns and earns the same points from many threads, and compares every balance with its ledger after each test
- **Load**: k6 scenarios, how to run them and results in [`load-test/`](load-test/README.md)

---

## Project structure

```
src/main/java/com/hotelreservation
├── HotelReservationApplication.java
├── config          # Security, cache, Kafka topics, OpenAPI
├── controller      # REST endpoints
├── domain          # JPA entities + enums
├── dto             # request/response records
├── event           # Kafka events, producer, consumers
├── exception       # global handler + custom errors
├── flashsale       # flash sales and their queue
├── image           # photo processing and storage
├── lock            # Redis distributed lock
├── loyalty         # points: ledger, tiers, money to points and back
├── mapper          # MapStruct mappers
├── notification    # Observer channels (Email/SMS)
├── payment         # Strategy + Factory (Razorpay/Stripe/PayPal)
├── repository      # Spring Data JPA repos
├── scheduler       # background jobs
├── security        # JWT filter/service, user details
└── service         # business logic incl. reservation engine
src/main/resources/db/migration   # Flyway V1 schema, V2 seed
docs/                              # diagrams, Postman
load-test/                         # k6 scenarios and results
```

See [`docs/DIAGRAMS.md`](docs/DIAGRAMS.md) for the ERD and the sequence diagrams.
