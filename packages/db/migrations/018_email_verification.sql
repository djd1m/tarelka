-- Mandatory pending registration is deliberately not an account/auth principal.
ALTER TABLE account ADD COLUMN email_verified_at timestamptz;
CREATE TABLE pending_email_registration (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX pending_email_expiry_idx ON pending_email_registration(expires_at);
CREATE TABLE email_verification_token (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  account_id uuid REFERENCES account(id) ON DELETE CASCADE,
  pending_registration_id uuid REFERENCES pending_email_registration(id) ON DELETE CASCADE,
  purpose text NOT NULL DEFAULT 'verify' CHECK (purpose='verify'),
  email_snapshot text NOT NULL,
  digest text NOT NULL UNIQUE CHECK (digest ~ '^[0-9a-f]{64}$'),
  issuing_session_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  delivery_state text NOT NULL DEFAULT 'pending' CHECK (delivery_state IN ('pending','accepted','failed','unknown')),
  CHECK ((account_id IS NULL) <> (pending_registration_id IS NULL))
);
CREATE INDEX email_token_account_idx ON email_verification_token(account_id);
CREATE INDEX email_token_pending_idx ON email_verification_token(pending_registration_id);
CREATE INDEX email_token_session_idx ON email_verification_token(issuing_session_hash);
CREATE INDEX email_token_expiry_idx ON email_verification_token(expires_at);
CREATE TABLE email_verification_admission (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  email_hash text NOT NULL,
  ip_hash text NOT NULL
);
CREATE INDEX email_admission_created_idx ON email_verification_admission(created_at);
CREATE INDEX email_admission_email_idx ON email_verification_admission(email_hash,created_at);
CREATE INDEX email_admission_ip_idx ON email_verification_admission(ip_hash,created_at);
GRANT SELECT,INSERT,UPDATE,DELETE ON pending_email_registration,email_verification_token,email_verification_admission TO n4_app;
-- Roll back behavior by selecting disabled mail, never by restoring register-before-proof.
