-- Content-free operational metering. Unknown usage/cost is NULL, never an implied zero.
CREATE TABLE model_usage_attempt (
  attempt_id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  recognition_id uuid REFERENCES recognition(id) ON DELETE SET NULL,
  device_session_id uuid REFERENCES device_session(id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (provider IN ('fake', 'live', 'openrouter', 'requesty')),
  model_role text NOT NULL CHECK (model_role IN ('haiku-4.5', 'sonnet-5')),
  model_name text,
  outcome text NOT NULL DEFAULT 'started' CHECK (outcome IN ('started', 'ok', 'failed', 'timeout', 'late')),
  input_tokens bigint CHECK (input_tokens >= 0),
  output_tokens bigint CHECK (output_tokens >= 0),
  cost_usd numeric CHECK (cost_usd >= 0)
);
CREATE INDEX model_usage_created_idx ON model_usage_attempt (created_at);

CREATE TABLE service_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  event_key text NOT NULL UNIQUE,
  type text NOT NULL CHECK (type IN ('pro_view', 'checkout_started', 'lenta_open', 'lenta_stores_ready', 'lenta_products_ready', 'lenta_cart_ready', 'lenta_cart_open')),
  device_session_id uuid REFERENCES device_session(id) ON DELETE SET NULL,
  account_id uuid REFERENCES account(id) ON DELETE SET NULL,
  recognition_id uuid REFERENCES recognition(id) ON DELETE SET NULL,
  partner_code_id uuid REFERENCES partner_code(id) ON DELETE SET NULL,
  payment_mode text CHECK (payment_mode IN ('fake', 'live'))
);
CREATE INDEX service_event_created_type_idx ON service_event (created_at, type);
CREATE INDEX payment_account_paid_idx ON payment (account_id, paid_at, id);
GRANT SELECT, INSERT, UPDATE, DELETE ON model_usage_attempt, service_event TO n4_app;

-- Rollback after stopping new application versions:
-- DROP TABLE service_event; DROP TABLE model_usage_attempt;
