-- When to next ask the gateway about a payment whose webhook has not arrived.
-- Payments already waiting become due at once.
ALTER TABLE payments ADD COLUMN next_check_at TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'utc');
CREATE INDEX idx_payments_next_check ON payments(next_check_at) WHERE status = 'INITIATED';
