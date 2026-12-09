CREATE TABLE telegram_browser_challenge (
  nonce_hash text PRIMARY KEY CHECK (nonce_hash ~ '^[0-9a-f]{64}$'),
  device_session_id uuid NOT NULL REFERENCES device_session(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX telegram_browser_challenge_expiry ON telegram_browser_challenge (expires_at);
CREATE INDEX telegram_browser_challenge_session ON telegram_browser_challenge (device_session_id, expires_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON telegram_browser_challenge TO n4_app;
-- Rollback after reverting browser-login code: DROP TABLE telegram_browser_challenge;
