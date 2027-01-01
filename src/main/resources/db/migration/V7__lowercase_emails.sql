-- "Ann@x.com" and "ann@x.com" used to be two accounts. If both exist, this stops with the address
-- in the error: merging two customers' bookings is not something a migration should guess at.
UPDATE users SET email = lower(email), updated_at = now() WHERE email <> lower(email);
ALTER TABLE users ADD CONSTRAINT users_email_lowercase CHECK (email = lower(email));

-- Ending all sessions of a user looked through every token.
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens(user_id);
