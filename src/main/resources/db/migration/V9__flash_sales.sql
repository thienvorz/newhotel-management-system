-- Rooms of one hotel, all alike, sold at a fixed price for one stay and only between two moments.
-- Ending a sale early sets ends_at, which can then be before starts_at.
CREATE TABLE flash_sales (
    id              BIGSERIAL PRIMARY KEY,
    hotel_id        BIGINT        NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
    name            VARCHAR(128)  NOT NULL,
    room_type       VARCHAR(32)   NOT NULL,
    capacity        INT           NOT NULL,
    rooms           INT           NOT NULL,
    check_in        DATE          NOT NULL,
    check_out       DATE          NOT NULL,
    price           NUMERIC(12,2) NOT NULL,
    starts_at       TIMESTAMP     NOT NULL,
    ends_at         TIMESTAMP     NOT NULL,
    created_at      TIMESTAMP     NOT NULL DEFAULT now(),
    updated_at      TIMESTAMP     NOT NULL DEFAULT now()
);
CREATE INDEX idx_flash_sales_ends_at ON flash_sales(ends_at);
CREATE INDEX idx_flash_sales_hotel ON flash_sales(hotel_id);

-- A night held for a sale is booked, so search and ordinary bookings skip it, but has no reservation until it is sold.
ALTER TABLE room_inventory ADD COLUMN flash_sale_id BIGINT REFERENCES flash_sales(id);
CREATE INDEX idx_inventory_flash_sale_unsold ON room_inventory(flash_sale_id, stay_date)
    WHERE flash_sale_id IS NOT NULL AND reservation_id IS NULL;

-- One room per customer and sale.
ALTER TABLE reservations ADD COLUMN flash_sale_id BIGINT REFERENCES flash_sales(id);
CREATE UNIQUE INDEX uq_reservations_flash_sale_customer ON reservations(flash_sale_id, customer_id)
    WHERE flash_sale_id IS NOT NULL AND status <> 'CANCELLED';
