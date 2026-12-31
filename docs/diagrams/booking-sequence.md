# Booking Sequence (High-Concurrency Path)

```mermaid
sequenceDiagram
    actor Customer
    participant API as Reservation API
    participant Redis
    participant DB as PostgreSQL
    participant GW as Payment gateway
    participant Hook as Payment webhook

    Customer->>API: POST /reservations (Idempotency-Key)
    API->>Redis: SET lock:room:{id} NX PX ttl
    alt lock held elsewhere, or a night already booked
        API-->>Customer: 409 room unavailable
    else room free
        API->>DB: lock inventory rows, INSERT reservation (PAYMENT_PENDING) + payment, COMMIT
        API->>Redis: release lock
        API-->>Customer: 200 PAYMENT_PENDING
        API-)GW: request payment (no lock or DB connection held)
        loop until settled
            Customer->>API: GET /reservations/{id}
        end
        GW-)Hook: signed outcome (redelivered until 2xx)
        Hook->>DB: record event id, SELECT reservation FOR UPDATE
        alt repeated event
            Hook->>Hook: ignore
        else paid, still PAYMENT_PENDING
            Hook->>DB: CONFIRMED
        else paid, but already expired or cancelled
            Hook->>DB: payment REFUND_PENDING (a job sends the refund)
        else payment failed
            Hook->>DB: release inventory, CANCELLED
        end
        Hook-->>GW: 200
    end
```
