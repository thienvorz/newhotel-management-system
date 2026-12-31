-- A client retrying the same booking sends the same key and gets the same reservation back.
ALTER TABLE reservations ADD COLUMN idempotency_key VARCHAR(64);
CREATE UNIQUE INDEX uq_reservations_idempotency ON reservations(customer_id, idempotency_key);

-- One payment per reservation.
DROP INDEX idx_payments_reservation;
CREATE UNIQUE INDEX uq_payments_reservation ON payments(reservation_id);
CREATE INDEX idx_payments_refund_pending ON payments(id) WHERE status = 'REFUND_PENDING';

-- Gateways deliver webhooks at least once; the primary key drops the repeats.
CREATE TABLE payment_webhook_events (
    event_id    VARCHAR(64) PRIMARY KEY,
    received_at TIMESTAMP   NOT NULL DEFAULT now()
);
