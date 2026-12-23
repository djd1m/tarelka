-- Additive. Historic events have no reliable code and remain unattributed.
SET LOCAL lock_timeout = '3s';
ALTER TABLE partner ADD COLUMN creation_request_id uuid UNIQUE;
ALTER TABLE partner_first_paid_attribution
  ADD COLUMN partner_code_id uuid REFERENCES partner_code(id) ON DELETE RESTRICT,
  ADD CONSTRAINT paid_code_requires_partner CHECK (partner_code_id IS NULL OR decision='fixed');
ALTER TABLE attribution ADD COLUMN acquisition_pending boolean NOT NULL DEFAULT false;
CREATE TABLE partner_acquisition (
  account_id uuid PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  partner_code_id uuid NOT NULL REFERENCES partner_code(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partner_acquisition_report ON partner_acquisition(partner_code_id,created_at);
GRANT SELECT, INSERT ON partner_acquisition TO n4_app;
REVOKE UPDATE, DELETE ON partner_acquisition FROM n4_app;
