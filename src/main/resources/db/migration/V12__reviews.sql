-- One review per booking, for good: a deleted one keeps its row without the text, so that a guest
-- can't get around an admin by deleting a hidden review and writing it again.
CREATE TABLE reviews (
    id              BIGSERIAL PRIMARY KEY,
    reservation_id  BIGINT      NOT NULL REFERENCES reservations(id),
    hotel_id        BIGINT      NOT NULL REFERENCES hotels(id),
    customer_id     BIGINT      NOT NULL REFERENCES users(id),
    rating          INT         NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment         TEXT,
    edited_at       TIMESTAMP,
    reply           TEXT,
    replied_at      TIMESTAMP,
    hidden_at       TIMESTAMP,
    hidden_by       BIGINT      REFERENCES users(id),
    hidden_reason   TEXT,
    deleted_at      TIMESTAMP,
    version         BIGINT      NOT NULL DEFAULT 0,
    created_at      TIMESTAMP   NOT NULL DEFAULT now(),
    updated_at      TIMESTAMP   NOT NULL DEFAULT now(),
    CONSTRAINT uq_reviews_reservation UNIQUE (reservation_id),
    CHECK (comment IS NOT NULL OR deleted_at IS NOT NULL)
);
-- Lists a hotel's reviews newest first, from any point on. The few hidden and deleted ones are skipped while reading.
CREATE INDEX idx_reviews_hotel ON reviews(hotel_id, id);

-- What guests think of a hotel, not to be confused with hotels.star_rating, the class of the hotel.
-- A table of its own: a new review must not count as a change to the hotel, whose version managers
-- compare before they save. Only reviews that guests can see are counted; no row means no review yet.
CREATE TABLE hotel_ratings (
    hotel_id        BIGINT PRIMARY KEY REFERENCES hotels(id) ON DELETE CASCADE,
    rated_1         INT NOT NULL DEFAULT 0 CHECK (rated_1 >= 0),
    rated_2         INT NOT NULL DEFAULT 0 CHECK (rated_2 >= 0),
    rated_3         INT NOT NULL DEFAULT 0 CHECK (rated_3 >= 0),
    rated_4         INT NOT NULL DEFAULT 0 CHECK (rated_4 >= 0),
    rated_5         INT NOT NULL DEFAULT 0 CHECK (rated_5 >= 0),
    reviews         INT GENERATED ALWAYS AS (rated_1 + rated_2 + rated_3 + rated_4 + rated_5) STORED,
    -- As shown to guests. Null without reviews.
    average         NUMERIC(2, 1) GENERATED ALWAYS AS (round(
                        (rated_1 + 2 * rated_2 + 3 * rated_3 + 4 * rated_4 + 5 * rated_5)::numeric
                        / nullif(rated_1 + rated_2 + rated_3 + rated_4 + rated_5, 0), 1)) STORED,
    -- Only for sorting: the average if there were ten more reviews of 3.5. So a single 5 doesn't beat
    -- 200 reviews of 4.8, and a hotel without reviews (3.5) stands above those that guests disliked.
    score           NUMERIC(6, 4) GENERATED ALWAYS AS (
                        (35 + rated_1 + 2 * rated_2 + 3 * rated_3 + 4 * rated_4 + 5 * rated_5)::numeric
                        / (10 + rated_1 + rated_2 + rated_3 + rated_4 + rated_5)) STORED
);
