-- PWA endpoint secrets are an encrypted tuple; no plaintext endpoint/keys are stored.
CREATE TABLE pwa_installation (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 install_token_hash text NOT NULL UNIQUE CHECK (install_token_hash ~ '^[0-9a-f]{64}$'),
 device_session_id uuid NOT NULL REFERENCES device_session(id) ON DELETE CASCADE,
 account_id uuid REFERENCES account(id) ON DELETE RESTRICT,
 generation bigint NOT NULL DEFAULT 1 CHECK (generation BETWEEN 1 AND 9007199254740991),
 state text NOT NULL DEFAULT 'unbound' CHECK (state IN ('unbound','active','revoked')),
 endpoint_digest text UNIQUE CHECK(endpoint_digest IS NULL OR endpoint_digest ~ '^[0-9a-f]{64}$'),
 secret_ciphertext bytea, secret_key_id text, secret_nonce bytea, secret_tag bytea,
 subscription_expires_at timestamptz, vapid_key_id text,
 last_client_seen_at timestamptz NOT NULL DEFAULT clock_timestamp(), revoked_at timestamptz, purge_after timestamptz,
 CHECK ((state='active' AND endpoint_digest IS NOT NULL AND secret_ciphertext IS NOT NULL
  AND secret_key_id IS NOT NULL AND octet_length(secret_nonce)=12 AND octet_length(secret_tag)=16
  AND secret_nonce IS NOT NULL AND secret_tag IS NOT NULL AND vapid_key_id IS NOT NULL AND revoked_at IS NULL)
 OR (state IN ('unbound','revoked') AND endpoint_digest IS NULL AND secret_ciphertext IS NULL
  AND secret_key_id IS NULL AND secret_nonce IS NULL AND secret_tag IS NULL AND vapid_key_id IS NULL
  AND subscription_expires_at IS NULL))
);
CREATE INDEX pwa_install_session ON pwa_installation(device_session_id,id);
CREATE INDEX pwa_install_account ON pwa_installation(account_id,id) WHERE account_id IS NOT NULL;
CREATE INDEX pwa_install_cleanup ON pwa_installation(last_client_seen_at,purge_after);
CREATE TABLE pwa_preference (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 installation_id uuid NOT NULL UNIQUE REFERENCES pwa_installation(id) ON DELETE CASCADE,
 version bigint NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 9007199254740991),
 enabled boolean NOT NULL DEFAULT false, timezone text NOT NULL CHECK(length(timezone) BETWEEN 1 AND 100),
 quiet_start text NOT NULL CHECK(quiet_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 quiet_end text NOT NULL CHECK(quiet_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 paused_until timestamptz, show_remaining boolean NOT NULL DEFAULT false, selected_at timestamptz
);
CREATE TABLE pwa_schedule (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 installation_id uuid NOT NULL REFERENCES pwa_installation(id) ON DELETE CASCADE,
 category text NOT NULL CHECK(category IN ('lunch','dinner')), enabled boolean NOT NULL DEFAULT false,
 local_time text NOT NULL CHECK(local_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 next_due_at timestamptz, last_admitted_at timestamptz,
 UNIQUE(installation_id,category)
);
CREATE INDEX pwa_schedule_due ON pwa_schedule(next_due_at) WHERE enabled;
CREATE TABLE pwa_dispatch (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 installation_id uuid NOT NULL REFERENCES pwa_installation(id) ON DELETE CASCADE,
 category text NOT NULL CHECK(category IN ('lunch','dinner')), local_date date NOT NULL,
 binding_generation bigint NOT NULL CHECK(binding_generation>0), preference_version bigint NOT NULL CHECK(preference_version>0),
 scheduled_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
 payload_snapshot jsonb, payload_snapshot_at timestamptz,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','leased','sending','accepted','skipped','failed','delivery_unknown')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3), not_before timestamptz NOT NULL,
 lease_owner uuid, lease_fence bigint NOT NULL DEFAULT 0 CHECK(lease_fence>=0), leased_until timestamptz,
 admitted_at timestamptz, completed_at timestamptz,
 terminal_reason text CHECK(terminal_reason IN ('revoked','stale_preferences','expired','quiet','paused','cooldown','daily_cap',
 'subscription_expired','provider_gone','provider_auth','provider_rejected','retry_exhausted','network_unknown','lease_lost','erased','disabled')),
 CHECK(expires_at=scheduled_at+interval '15 minutes'),
 CHECK((payload_snapshot IS NULL)=(payload_snapshot_at IS NULL)),
 CHECK(payload_snapshot IS NULL OR (jsonb_typeof(payload_snapshot)='object' AND octet_length(payload_snapshot::text)<=512)),
 UNIQUE(installation_id,category,local_date)
);
CREATE INDEX pwa_dispatch_queue ON pwa_dispatch(not_before,leased_until) WHERE status IN ('queued','leased');
CREATE INDEX pwa_dispatch_admission ON pwa_dispatch(installation_id,admitted_at) WHERE admitted_at IS NOT NULL;
CREATE TABLE pwa_mutation_receipt (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 installation_id uuid NOT NULL REFERENCES pwa_installation(id) ON DELETE CASCADE,
 device_session_id uuid NOT NULL REFERENCES device_session(id) ON DELETE CASCADE,
 binding_generation bigint NOT NULL CHECK(binding_generation>0), method text NOT NULL CHECK(method IN ('POST','PUT','DELETE')),
 route text NOT NULL CHECK(route IN ('bootstrap','opt-in','preferences','subscription')), idempotency_key uuid NOT NULL,
 request_hash text NOT NULL CHECK(request_hash ~ '^[0-9a-f]{64}$'), status_code integer NOT NULL CHECK(status_code IN (200,201)),
 response_snapshot jsonb NOT NULL CHECK(jsonb_typeof(response_snapshot)='object' AND octet_length(response_snapshot::text)<=2048),
 expires_at timestamptz NOT NULL,
 UNIQUE(installation_id,device_session_id,method,route,idempotency_key)
);
CREATE INDEX pwa_receipt_expiry ON pwa_mutation_receipt(expires_at);
GRANT SELECT,INSERT,UPDATE,DELETE ON pwa_installation,pwa_preference,pwa_schedule,pwa_dispatch,pwa_mutation_receipt TO n4_app;
-- Roll back behavior with push disabled and a kill SW; do not drop live ownership state.
