# Diagrams

## Entity Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ REFRESH_TOKENS : has
    USERS ||--o{ HOTELS : manages
    USERS ||--o{ RESERVATIONS : books
    HOTELS ||--o{ ROOMS : contains
    HOTELS ||--o{ HOTEL_PHOTOS : "shows in order"
    IMAGES ||--o| HOTEL_PHOTOS : "stored as"
    HOTELS }o--o{ AMENITIES : offers
    ROOMS ||--o{ ROOM_INVENTORY : "has daily"
    ROOMS ||--o{ RESERVATIONS : "booked as"
    RESERVATIONS ||--|| PAYMENTS : "paid via"
    RESERVATIONS ||--o| REVIEWS : "reviewed in"
    USERS ||--o{ REVIEWS : writes
    HOTELS ||--o{ REVIEWS : "is reviewed in"
    HOTELS ||--o| HOTEL_RATINGS : "summed up in"
    HOTELS ||--o{ FLASH_SALES : runs
    IMAGES |o--o| USERS : "photo of"
    FLASH_SALES |o--o{ ROOM_INVENTORY : holds
    FLASH_SALES |o--o{ RESERVATIONS : "sold in"

    USERS {
        bigint id PK
        string email UK
        string password
        string full_name
        string role
        boolean enabled
        string phone
        uuid photo_id FK
        int session_epoch
    }
    IMAGES {
        uuid id PK
        timestamptz created_at
    }
    HOTELS {
        bigint id PK
        string name
        string city
        int star_rating
        bigint manager_id FK
        boolean active
        string phone
        string check_in_time
        string check_out_time
        text house_rules
        bigint version
        bigint photos_version
    }
    HOTEL_PHOTOS {
        uuid image_id PK "also FK"
        bigint hotel_id FK
        int position
        int width
        int height
    }
    ROOMS {
        bigint id PK
        bigint hotel_id FK
        string room_number
        string room_type
        int capacity
        numeric price
        string status
        bigint version
    }
    FLASH_SALES {
        bigint id PK
        bigint hotel_id FK
        string name
        string room_type
        int capacity
        int rooms
        date check_in
        date check_out
        numeric price
        timestamp starts_at
        timestamp ends_at
    }
    ROOM_INVENTORY {
        bigint id PK
        bigint room_id FK
        date stay_date
        boolean booked
        bigint reservation_id
        bigint flash_sale_id FK
        bigint version
    }
    RESERVATIONS {
        bigint id PK
        bigint customer_id FK
        bigint hotel_id FK
        bigint room_id FK
        date check_in
        date check_out
        int guests
        numeric total_amount
        string status
        timestamp expires_at
        bigint flash_sale_id FK
        bigint version
    }
    REVIEWS {
        bigint id PK
        bigint reservation_id FK "unique"
        bigint hotel_id FK
        bigint customer_id FK
        int rating "1 to 5"
        text comment
        timestamp edited_at
        text reply
        timestamp replied_at
        timestamp hidden_at
        bigint hidden_by FK
        text hidden_reason
        timestamp deleted_at
        bigint version
    }
    HOTEL_RATINGS {
        bigint hotel_id PK "also FK"
        int rated_1 "and so on to rated_5"
        int reviews "generated"
        numeric average "generated, as shown"
        numeric score "generated, for sorting"
    }
    PAYMENTS {
        bigint id PK
        bigint reservation_id FK
        string gateway
        numeric amount
        string status
        string transaction_ref
        int attempts
    }
```

## Changing a review

Everything that changes what a review adds to the hotel's rating takes the same two locks in the same order.

```mermaid
sequenceDiagram
    actor User as Guest, manager or admin
    participant API as Review API
    participant DB as PostgreSQL

    User->>API: new review, edit, reply, hide, show or delete
    alt new review
        API->>DB: INSERT review (unique per reservation)
        Note over DB: a second one at the same time waits, then fails: 409
    else any other change
        API->>DB: SELECT review FOR UPDATE
        API->>API: check version and rules, remember what it counted for before
        API->>DB: UPDATE review
    end
    opt what it counts for has changed
        API->>DB: UPDATE hotel_ratings SET rated_n = rated_n + 1 or - 1
        Note over DB: locks the hotel's row here, average and score follow by themselves
    end
    API->>DB: COMMIT
    API-->>User: 200 or 204
```

## Booking Sequence Diagram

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
