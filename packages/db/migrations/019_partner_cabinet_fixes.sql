-- Additive only. New enum value is used by runtime AFTER this migration commits.
ALTER TYPE growth_event_type ADD VALUE 'referral_visit';
CREATE TABLE session_install_event (
  device_session_id uuid PRIMARY KEY REFERENCES device_session(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO session_install_event (device_session_id, created_at)
SELECT device_session_id, min(created_at) FROM growth_event WHERE type='install' GROUP BY device_session_id;
CREATE TABLE partner_first_paid_attribution (
  account_id uuid PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  partner_id uuid REFERENCES partner(id) ON DELETE RESTRICT,
  first_payment_id uuid REFERENCES payment(id) ON DELETE SET NULL,
  decision text NOT NULL CHECK (decision IN ('fixed','none','legacy_unresolved')),
  origin text NOT NULL CHECK (origin IN ('first_success','legacy_fixed','legacy_unresolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((decision='fixed') = (partner_id IS NOT NULL))
);
-- Preserve established locks. Absence of a commission is not evidence of first-paid none.
INSERT INTO partner_first_paid_attribution (account_id,partner_id,decision,origin)
SELECT a.id, CASE WHEN count(DISTINCT s.commission_partner_id)=1 THEN min(s.commission_partner_id::text)::uuid END,
  CASE WHEN count(DISTINCT s.commission_partner_id)=1 THEN 'fixed' ELSE 'legacy_unresolved' END,
  CASE WHEN count(DISTINCT s.commission_partner_id)=1 THEN 'legacy_fixed' ELSE 'legacy_unresolved' END
FROM account a LEFT JOIN subscription s ON s.account_id=a.id
WHERE EXISTS (SELECT 1 FROM payment p WHERE p.account_id=a.id AND p.status IN ('succeeded','refunded','chargeback'))
   OR EXISTS (SELECT 1 FROM subscription sx WHERE sx.account_id=a.id AND sx.commission_partner_id IS NOT NULL)
GROUP BY a.id;
-- Application can insert a decision once, never change/delete an existing financial lock.
REVOKE UPDATE, DELETE ON partner_first_paid_attribution FROM n4_app;
CREATE INDEX commission_history_idx ON commission_entry(partner_id,created_at DESC,id DESC);
-- Rollback: retain these tables/locks and the enum value. Destructive down migration is unsafe.
