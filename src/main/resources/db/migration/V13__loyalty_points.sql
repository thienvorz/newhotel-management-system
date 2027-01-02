-- Points that customers earn by staying and use for a discount. 1 point is worth 1 cent.

-- total_amount stays the price of the stay. What the customer pays is total_amount - points_used / 100.
ALTER TABLE reservations ADD COLUMN points_used BIGINT NOT NULL DEFAULT 0;
ALTER TABLE reservations ADD CONSTRAINT reservations_points_used_check
    CHECK (points_used >= 0 AND points_used <= total_amount * 100);

-- One row per customer, for two reasons: it is what simultaneous changes wait for, and the CHECK
-- refuses to spend more than there is, whatever the application thinks.
CREATE TABLE points_accounts (
    customer_id     BIGINT PRIMARY KEY REFERENCES users(id),
    balance         BIGINT NOT NULL DEFAULT 0 CONSTRAINT points_accounts_balance_check CHECK (balance >= 0)
);

-- Every change of a balance, for good. A mistake is corrected by another entry.
CREATE TABLE points_ledger (
    id              BIGSERIAL PRIMARY KEY,
    customer_id     BIGINT      NOT NULL REFERENCES users(id),
    type            VARCHAR(16) NOT NULL,
    points          BIGINT      NOT NULL,
    reservation_id  BIGINT      REFERENCES reservations(id),
    amount_paid     NUMERIC(12,2), -- the money the points were earned with; decides the tier
    reason          TEXT,
    adjusted_by     BIGINT      REFERENCES users(id),
    idempotency_key VARCHAR(64),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- A stay earns points once, and gets those spent on it back once, however often and simultaneously it is asked for.
    CONSTRAINT uq_points_ledger_reservation UNIQUE (reservation_id, type),
    CONSTRAINT uq_points_ledger_adjustment UNIQUE (adjusted_by, idempotency_key),
    CONSTRAINT points_ledger_entry_check CHECK (CASE type
        WHEN 'EARNED'   THEN points > 0  AND reservation_id IS NOT NULL AND amount_paid IS NOT NULL
        WHEN 'SPENT'    THEN points < 0  AND reservation_id IS NOT NULL
        WHEN 'RETURNED' THEN points > 0  AND reservation_id IS NOT NULL
        WHEN 'ADJUSTED' THEN points <> 0 AND reason IS NOT NULL AND adjusted_by IS NOT NULL AND idempotency_key IS NOT NULL
        ELSE false END)
);
CREATE INDEX idx_points_ledger_customer ON points_ledger(customer_id, id);

-- The balance follows from the ledger here and nowhere else, so the two can't drift apart.
-- AFTER, not BEFORE: an entry that is not stored in the end must not count.
CREATE FUNCTION points_ledger_apply() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO points_accounts (customer_id) VALUES (NEW.customer_id) ON CONFLICT DO NOTHING;
    UPDATE points_accounts SET balance = balance + NEW.points WHERE customer_id = NEW.customer_id;
    RETURN NULL;
END $$;
CREATE TRIGGER points_ledger_apply AFTER INSERT ON points_ledger
    FOR EACH ROW EXECUTE FUNCTION points_ledger_apply();

CREATE FUNCTION points_refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% of % is not allowed, add an entry to points_ledger instead', TG_OP, TG_TABLE_NAME;
END $$;
CREATE TRIGGER points_ledger_append_only BEFORE UPDATE OR DELETE ON points_ledger
    FOR EACH ROW EXECUTE FUNCTION points_refuse_change();
CREATE TRIGGER points_ledger_no_truncate BEFORE TRUNCATE ON points_ledger
    FOR EACH STATEMENT EXECUTE FUNCTION points_refuse_change();
-- Depth 0: not from within points_ledger_apply.
CREATE TRIGGER points_accounts_only_by_ledger BEFORE UPDATE OR DELETE ON points_accounts
    FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION points_refuse_change();
