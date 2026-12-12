-- Email delivery state for queued notifications, and one-time password reset links.
ALTER TABLE notifications ADD COLUMN reply_to TEXT NOT NULL DEFAULT '';
ALTER TABLE notifications ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN last_error TEXT NOT NULL DEFAULT '';
ALTER TABLE notifications ADD COLUMN claimed_at BIGINT;
ALTER TABLE notifications ADD COLUMN sent_at BIGINT;
ALTER TABLE notifications ADD CONSTRAINT notifications_status CHECK(status IN ('queued','sending','sent','failed'));
CREATE INDEX notifications_pending ON notifications(id) WHERE status IN ('queued','sending');

-- Only a SHA-256 of each reset token is stored, so the database alone can't be used to reset passwords.
CREATE TABLE password_resets(
  token_hash TEXT PRIMARY KEY,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  expires BIGINT NOT NULL,
  used_at BIGINT,
  created_at BIGINT NOT NULL
);
CREATE INDEX password_resets_restaurant ON password_resets(restaurant_id);
