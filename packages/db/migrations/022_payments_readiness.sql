-- Forward-only financial evidence. 021 belongs to PWA. No historical identity,
-- fee, refund, fulfillment or ledger facts are inferred/backfilled.
ALTER TABLE account ADD COLUMN payment_dispatch_epoch bigint NOT NULL DEFAULT 0
  CHECK (payment_dispatch_epoch >= 0);
ALTER TABLE payment_intent
  ADD COLUMN snapshot_version integer,
  ADD COLUMN provider text,
  ADD COLUMN environment text,
  ADD COLUMN merchant_id text,
  ADD COLUMN provider_payment_id text,
  ADD COLUMN period_days integer CHECK (period_days > 0 AND period_days <= 3660),
  ADD COLUMN description text CHECK (char_length(description) BETWEEN 1 AND 128),
  ADD COLUMN receipt_snapshot jsonb,
  ADD COLUMN return_url text CHECK (octet_length(return_url) <= 2048),
  ADD COLUMN provider_request_version integer,
  ADD COLUMN provider_request_bytes bytea CHECK (octet_length(provider_request_bytes) BETWEEN 1 AND 65536),
  ADD COLUMN request_fingerprint text CHECK (request_fingerprint ~ '^[0-9a-f]{64}$'),
  ADD COLUMN snapshot_scrubbed_at timestamptz,
  ADD COLUMN first_dispatch_at timestamptz,
  ADD COLUMN next_attempt_generation bigint NOT NULL DEFAULT 0 CHECK (next_attempt_generation >= 0),
  ADD CONSTRAINT payment_intent_identity CHECK (
    (snapshot_version IS NULL AND provider IS NULL AND environment IS NULL AND merchant_id IS NULL)
    OR (snapshot_version = 1 AND provider IS NOT NULL AND environment IS NOT NULL AND (
      (provider = 'fake' AND environment = 'fake' AND merchant_id IS NULL)
      OR (provider = 'yookassa' AND environment IN ('test','live') AND merchant_id IS NOT NULL AND merchant_id ~ '^[0-9]{1,64}$')))),
  ADD CONSTRAINT payment_intent_snapshot CHECK (snapshot_version IS NULL OR (
    period_days IS NOT NULL AND description IS NOT NULL AND receipt_snapshot IS NOT NULL
    AND receipt_snapshot-'email' = '{"version":1,"solution":"yoo_receipt","vatCode":1,"paymentSubject":"service","paymentMode":"full_payment","internet":true}'::jsonb
    AND return_url IS NOT NULL AND provider_request_version IS NOT NULL AND provider_request_version = 1
    AND ((snapshot_scrubbed_at IS NULL AND provider_request_bytes IS NOT NULL AND request_fingerprint IS NOT NULL
          AND receipt_snapshot ? 'email' AND jsonb_typeof(receipt_snapshot->'email')='string')
      OR (snapshot_scrubbed_at IS NOT NULL AND provider_request_bytes IS NULL AND request_fingerprint IS NULL
          AND NOT receipt_snapshot ? 'email'))));
CREATE UNIQUE INDEX payment_intent_one_known_open ON payment_intent(account_id)
  WHERE snapshot_version IS NOT NULL AND status='created';
CREATE UNIQUE INDEX payment_intent_remote_identity ON payment_intent(provider,environment,coalesce(merchant_id,''),provider_payment_id)
  WHERE snapshot_version IS NOT NULL AND provider_payment_id IS NOT NULL;

CREATE TABLE payment_dispatch_attempt (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  intent_id uuid NOT NULL REFERENCES payment_intent(id) ON DELETE CASCADE,
  account_epoch bigint NOT NULL CHECK (account_epoch >= 0),
  generation bigint NOT NULL CHECK (generation > 0),
  state text NOT NULL CHECK (state IN ('queued','admitted','finished','canceled')),
  admitted_at timestamptz,
  expires_at timestamptz,
  terminal_outcome text CHECK (terminal_outcome IN ('unknown','succeeded','canceled','refused','erased','superseded','expired')),
  UNIQUE(intent_id,generation),
  CHECK ((admitted_at IS NULL) = (expires_at IS NULL)),
  CHECK (expires_at IS NULL OR (expires_at > admitted_at AND expires_at <= admitted_at + interval '5 seconds')),
  CHECK (state <> 'admitted' OR admitted_at IS NOT NULL),
  CHECK ((state IN ('finished','canceled')) = (terminal_outcome IS NOT NULL))
);
CREATE UNIQUE INDEX payment_dispatch_one_admitted ON payment_dispatch_attempt(intent_id) WHERE state='admitted';
CREATE INDEX payment_dispatch_queued ON payment_dispatch_attempt(intent_id) WHERE state='queued';

-- Preserve nullable provenance for every historical row. Unknown fee/net is NULL,
-- never an invented zero. Legacy fulfillment NULL is intentionally not regrantable.
ALTER TABLE payment
  ALTER COLUMN fee_minor DROP NOT NULL,
  ALTER COLUMN net_minor DROP NOT NULL,
  ADD COLUMN environment text,
  ADD COLUMN merchant_id text,
  ADD COLUMN intent_id uuid REFERENCES payment_intent(id) ON DELETE RESTRICT,
  ADD COLUMN fulfillment_state text CHECK (fulfillment_state IN ('unfulfilled','granted','blocked')),
  ADD COLUMN refund_state text CHECK (refund_state IN ('none','partial','full')),
  ADD COLUMN refund_total_minor integer CHECK (refund_total_minor >= 0 AND refund_total_minor <= gross_minor),
  ADD COLUMN refund_version text CHECK (refund_version ~ '^[0-9a-f]{64}$'),
  ADD COLUMN resolved_refund_version text CHECK (resolved_refund_version ~ '^[0-9a-f]{64}$'),
  ADD COLUMN review_reason text,
  ADD COLUMN receipt_registration text CHECK (receipt_registration IN ('unknown','pending','succeeded','canceled')),
  ADD CONSTRAINT payment_known_identity CHECK ((environment IS NULL AND merchant_id IS NULL) OR (
    (provider='fake' AND environment='fake' AND merchant_id IS NULL)
    OR (provider='yookassa' AND environment IN ('test','live') AND merchant_id IS NOT NULL AND merchant_id ~ '^[0-9]{1,64}$'))),
  ADD CONSTRAINT payment_refund_classification CHECK (refund_state IS NULL OR (
    refund_total_minor IS NOT NULL AND (
      (refund_state='none' AND refund_total_minor=0)
      OR (refund_state='partial' AND refund_total_minor>0 AND refund_total_minor<gross_minor)
      OR (refund_state='full' AND refund_total_minor=gross_minor AND gross_minor>0))));
ALTER TABLE payment DROP CONSTRAINT payment_provider_unique;
CREATE UNIQUE INDEX payment_provider_legacy_unique ON payment(provider,provider_payment_id) WHERE environment IS NULL;
CREATE UNIQUE INDEX payment_provider_identity_unique ON payment(provider,environment,coalesce(merchant_id,''),provider_payment_id) WHERE environment IS NOT NULL;
CREATE UNIQUE INDEX payment_intent_fulfillment_once ON payment(intent_id) WHERE intent_id IS NOT NULL;
ALTER TABLE payment_event ADD COLUMN environment text, ADD COLUMN merchant_id text;
ALTER TABLE payment_event ADD CONSTRAINT payment_event_known_identity CHECK ((environment IS NULL AND merchant_id IS NULL) OR (
  (provider='fake' AND environment='fake' AND merchant_id IS NULL)
  OR (provider='yookassa' AND environment IN ('test','live') AND merchant_id IS NOT NULL AND merchant_id ~ '^[0-9]{1,64}$')));
ALTER TABLE payment_event DROP CONSTRAINT payment_event_unique;
CREATE UNIQUE INDEX payment_event_legacy_unique ON payment_event(provider,provider_event_id) WHERE environment IS NULL;
CREATE UNIQUE INDEX payment_event_identity_unique ON payment_event(provider,environment,coalesce(merchant_id,''),provider_event_id) WHERE environment IS NOT NULL;

CREATE TABLE payment_refund (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  payment_id uuid NOT NULL REFERENCES payment(id) ON DELETE RESTRICT,
  provider text NOT NULL,
  environment text NOT NULL,
  merchant_id text,
  provider_refund_id text NOT NULL CHECK (octet_length(provider_refund_id) BETWEEN 1 AND 128),
  provider_payment_id text NOT NULL CHECK (octet_length(provider_payment_id) BETWEEN 1 AND 128),
  amount_minor integer NOT NULL CHECK (amount_minor > 0),
  refunded_at timestamptz NOT NULL,
  provider_refunded_at text NOT NULL CHECK (char_length(provider_refunded_at) BETWEEN 20 AND 64),
  receipt_registration text NOT NULL CHECK (receipt_registration IN ('unknown','pending','succeeded','canceled')),
  CHECK ((provider='fake' AND environment='fake' AND merchant_id IS NULL)
    OR (provider='yookassa' AND environment IN ('test','live') AND merchant_id IS NOT NULL AND merchant_id ~ '^[0-9]{1,64}$'))
);
CREATE UNIQUE INDEX payment_refund_identity_unique ON payment_refund(provider,environment,coalesce(merchant_id,''),provider_refund_id);
CREATE INDEX payment_refund_payment ON payment_refund(payment_id,id);
CREATE TABLE refund_resolution (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  payment_id uuid NOT NULL REFERENCES payment(id) ON DELETE RESTRICT,
  refund_version text NOT NULL CHECK (refund_version ~ '^[0-9a-f]{64}$'),
  idempotency_key text NOT NULL CHECK (octet_length(idempotency_key) BETWEEN 1 AND 128),
  canonical_request_hash text NOT NULL CHECK (canonical_request_hash ~ '^[0-9a-f]{64}$'),
  original_accrual_id uuid REFERENCES commission_entry(id) ON DELETE RESTRICT,
  original_accrual_minor integer NOT NULL CHECK (original_accrual_minor >= 0),
  previous_target_minor integer NOT NULL CHECK (previous_target_minor >= 0),
  target_clawback_minor integer NOT NULL CHECK (target_clawback_minor >= previous_target_minor AND target_clawback_minor <= original_accrual_minor),
  entitlement_action text NOT NULL CHECK (entitlement_action IN ('preserve','set_end')),
  expected_end timestamptz,
  new_end timestamptz,
  actor_account_id uuid NOT NULL REFERENCES account(id) ON DELETE RESTRICT,
  evidence_ref text NOT NULL CHECK (char_length(evidence_ref) BETWEEN 1 AND 128 AND evidence_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:-]*$'),
  UNIQUE(payment_id,idempotency_key),
  CHECK ((entitlement_action='preserve' AND new_end IS NULL)
    OR (entitlement_action='set_end' AND expected_end IS NOT NULL AND new_end IS NOT NULL AND new_end<=expected_end))
);
ALTER TABLE commission_entry ADD COLUMN resolution_id uuid REFERENCES refund_resolution(id) ON DELETE RESTRICT;
ALTER TABLE commission_entry ADD CONSTRAINT commission_resolution_kind CHECK (resolution_id IS NULL OR kind='clawback');
DROP INDEX commission_clawback_once;
CREATE UNIQUE INDEX commission_clawback_once ON commission_entry(payment_id) WHERE kind='clawback' AND resolution_id IS NULL;
CREATE UNIQUE INDEX commission_resolution_delta_once ON commission_entry(resolution_id) WHERE resolution_id IS NOT NULL;
CREATE INDEX payment_review_inbox ON payment(created_at,id) WHERE refund_version IS NOT NULL;

-- Financial audit rows are append-only even for application-role callers using SQL.
CREATE FUNCTION payments_readiness_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'immutable payment evidence' USING ERRCODE='23514'; END $$;
CREATE TRIGGER payment_refund_immutable BEFORE UPDATE OR DELETE ON payment_refund
  FOR EACH ROW EXECUTE FUNCTION payments_readiness_append_only();
CREATE TRIGGER refund_resolution_immutable BEFORE UPDATE OR DELETE ON refund_resolution
  FOR EACH ROW EXECUTE FUNCTION payments_readiness_append_only();

CREATE FUNCTION payments_readiness_intent_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- A legacy record can never silently acquire guessed provenance/snapshot.
  IF OLD.snapshot_version IS NULL THEN
    IF NEW.snapshot_version IS NOT NULL OR NEW.provider IS DISTINCT FROM OLD.provider
      OR NEW.environment IS DISTINCT FROM OLD.environment OR NEW.merchant_id IS DISTINCT FROM OLD.merchant_id THEN
      RAISE EXCEPTION 'legacy payment provenance is unknown' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF ROW(NEW.snapshot_version,NEW.account_id,NEW.idempotency_key,NEW.created_at,NEW.price_minor,
         NEW.provider,NEW.environment,NEW.merchant_id,NEW.period_days,NEW.description,NEW.return_url,NEW.provider_request_version)
    IS DISTINCT FROM ROW(OLD.snapshot_version,OLD.account_id,OLD.idempotency_key,OLD.created_at,OLD.price_minor,
         OLD.provider,OLD.environment,OLD.merchant_id,OLD.period_days,OLD.description,OLD.return_url,OLD.provider_request_version)
    OR (OLD.provider_payment_id IS NOT NULL AND NEW.provider_payment_id IS DISTINCT FROM OLD.provider_payment_id)
    OR (OLD.first_dispatch_at IS NOT NULL AND NEW.first_dispatch_at IS DISTINCT FROM OLD.first_dispatch_at)
    OR NEW.next_attempt_generation < OLD.next_attempt_generation THEN
    RAISE EXCEPTION 'immutable payment purchase' USING ERRCODE='23514';
  END IF;
  IF ROW(NEW.receipt_snapshot,NEW.provider_request_bytes,NEW.request_fingerprint,NEW.snapshot_scrubbed_at)
    IS DISTINCT FROM ROW(OLD.receipt_snapshot,OLD.provider_request_bytes,OLD.request_fingerprint,OLD.snapshot_scrubbed_at) THEN
    IF NOT (OLD.snapshot_scrubbed_at IS NULL AND NEW.snapshot_scrubbed_at IS NOT NULL
       AND NEW.receipt_snapshot = OLD.receipt_snapshot - 'email'
       AND NEW.provider_request_bytes IS NULL AND NEW.request_fingerprint IS NULL) THEN
      RAISE EXCEPTION 'immutable receipt; only irreversible scrub allowed' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_intent_immutable BEFORE UPDATE ON payment_intent
  FOR EACH ROW EXECUTE FUNCTION payments_readiness_intent_immutable();
-- Rollback: disable external money writers, retain all evidence and use compatible
-- forward fixes. Never drop refund/resolution rows or reinstate blanket clawbacks.

CREATE FUNCTION payments_readiness_payment_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.environment IS NULL THEN
    IF NEW.environment IS NOT NULL OR NEW.merchant_id IS DISTINCT FROM OLD.merchant_id THEN
      RAISE EXCEPTION 'legacy payment provenance is unknown' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF ROW(NEW.provider,NEW.environment,NEW.merchant_id,NEW.provider_payment_id,NEW.intent_id,NEW.gross_minor,NEW.paid_at,NEW.account_id)
    IS DISTINCT FROM ROW(OLD.provider,OLD.environment,OLD.merchant_id,OLD.provider_payment_id,OLD.intent_id,OLD.gross_minor,OLD.paid_at,OLD.account_id)
    OR (OLD.refund_total_minor IS NOT NULL AND (NEW.refund_total_minor IS NULL OR NEW.refund_total_minor<OLD.refund_total_minor))
    OR (OLD.refund_state='full' AND (NEW.refund_state IS DISTINCT FROM 'full' OR NEW.status<>'refunded')) THEN
    RAISE EXCEPTION 'immutable payment identity or refund regression' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_identity_immutable BEFORE UPDATE ON payment
  FOR EACH ROW EXECUTE FUNCTION payments_readiness_payment_immutable();

CREATE FUNCTION payments_readiness_resolution_accrual() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.original_accrual_id IS NULL THEN
    IF NEW.original_accrual_minor<>0 THEN RAISE EXCEPTION 'missing original accrual' USING ERRCODE='23514'; END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM commission_entry c WHERE c.id=NEW.original_accrual_id
    AND c.payment_id=NEW.payment_id AND c.kind='accrual' AND c.amount_minor=NEW.original_accrual_minor) THEN
    RAISE EXCEPTION 'resolution original accrual mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refund_resolution_original BEFORE INSERT ON refund_resolution
  FOR EACH ROW EXECUTE FUNCTION payments_readiness_resolution_accrual();
CREATE FUNCTION payments_readiness_resolution_delta() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.resolution_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM refund_resolution r JOIN commission_entry a ON a.id=r.original_accrual_id
    WHERE r.id=NEW.resolution_id AND r.payment_id=NEW.payment_id AND a.partner_id=NEW.partner_id
      AND NEW.kind='clawback' AND NEW.amount_minor=-(r.target_clawback_minor-r.previous_target_minor)
  ) THEN RAISE EXCEPTION 'resolution delta mismatch' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER commission_resolution_delta BEFORE INSERT ON commission_entry
  FOR EACH ROW EXECUTE FUNCTION payments_readiness_resolution_delta();
