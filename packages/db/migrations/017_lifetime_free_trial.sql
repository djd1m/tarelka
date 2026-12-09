-- Free is ten accepted/model attempts in total. Day boundaries never refill it.
CREATE TABLE free_trial_budget (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  used integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  historical_coverage_complete boolean NOT NULL DEFAULT true
);
ALTER TABLE account ADD COLUMN free_trial_budget_id uuid REFERENCES free_trial_budget(id);
ALTER TABLE device_session ADD COLUMN free_trial_budget_id uuid REFERENCES free_trial_budget(id);
CREATE INDEX account_free_trial_budget_idx ON account(free_trial_budget_id);
CREATE INDEX device_free_trial_budget_idx ON device_session(free_trial_budget_id);
CREATE TABLE free_trial_charge (
  attempt_id text PRIMARY KEY,
  budget_id uuid NOT NULL REFERENCES free_trial_budget(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX free_trial_charge_budget_idx ON free_trial_charge(budget_id);
-- A reservation survives midnight/restarts and also covers paid attempts.
CREATE TABLE scan_quota_receipt (
  attempt_id text PRIMARY KEY,
  recognition_id uuid REFERENCES recognition(id) ON DELETE SET NULL,
  device_session_id uuid REFERENCES device_session(id) ON DELETE SET NULL,
  details jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE scan_quota_daily_charge (
  attempt_id text NOT NULL REFERENCES scan_quota_receipt(attempt_id) ON DELETE CASCADE,
  day date NOT NULL,
  PRIMARY KEY(attempt_id,day)
);
ALTER TABLE recognition ADD COLUMN quota_details jsonb;

-- Only UUID device counters can be attributed. IP rows never enter a personal
-- trial. Exclude any session with paid history (including retained recognition
-- ownership after logout); a counter's initial limit cannot rule out upgrades
-- during that day. Uncertain/excluded history is explicitly marked incomplete.
DO $$
DECLARE v_session record; v_account record; v_edge record; v_source uuid; v_target uuid; trial_budget_id uuid; paid boolean; uncertain boolean; n integer;
BEGIN
  FOR v_session IN SELECT id,account_id FROM device_session LOOP
    SELECT EXISTS(SELECT 1 FROM subscription sub WHERE sub.account_id=v_session.account_id
      OR sub.account_id IN (SELECT r.account_id FROM recognition r WHERE r.device_session_id=v_session.id AND r.account_id IS NOT NULL)) INTO paid;
    SELECT COALESCE(sum(used) FILTER (WHERE "limit"=10 AND used<=10 AND NOT paid),0)::integer,
      paid OR EXISTS(SELECT 1 FROM scan_quota_counter q WHERE q.scope='user' AND q.scope_key=v_session.id::text AND (q."limit"<>10 OR q.used>10))
      OR (EXISTS(SELECT 1 FROM recognition r WHERE r.device_session_id=v_session.id)
        AND NOT EXISTS(SELECT 1 FROM scan_quota_counter q WHERE q.scope='user' AND q.scope_key=v_session.id::text))
      INTO n,uncertain FROM scan_quota_counter WHERE scope='user' AND scope_key=v_session.id::text;
    INSERT INTO free_trial_budget(used,historical_coverage_complete) VALUES(n,NOT uncertain) RETURNING id INTO trial_budget_id;
    UPDATE device_session SET free_trial_budget_id=trial_budget_id WHERE id=v_session.id;
  END LOOP;
  FOR v_account IN SELECT id FROM account WHERE status<>'erased' LOOP
    SELECT COALESCE(sum(used),0)::integer INTO n FROM free_trial_budget
      WHERE id IN (SELECT free_trial_budget_id FROM device_session WHERE account_id=v_account.id);
    SELECT EXISTS(SELECT 1 FROM subscription WHERE account_id=v_account.id)
      OR EXISTS(SELECT 1 FROM free_trial_budget WHERE NOT historical_coverage_complete
        AND id IN (SELECT free_trial_budget_id FROM device_session WHERE account_id=v_account.id)) INTO uncertain;
    INSERT INTO free_trial_budget(used,historical_coverage_complete) VALUES(n,NOT uncertain) RETURNING id INTO trial_budget_id;
    UPDATE account SET free_trial_budget_id=trial_budget_id WHERE id=v_account.id;
    UPDATE device_session SET free_trial_budget_id=trial_budget_id WHERE account_id=v_account.id;
  END LOOP;
  -- Old logout detached the session but kept established recognition ownership.
  -- Union these known identity links without changing auth/data ownership. Each
  -- merge retargets every reference, so transitive/repeated edges count once.
  FOR v_edge IN
    SELECT ds.id AS session_id,ds.account_id FROM device_session ds JOIN account acc ON acc.id=ds.account_id WHERE acc.status<>'erased'
    UNION SELECT r.device_session_id,r.account_id FROM recognition r JOIN account acc ON acc.id=r.account_id WHERE acc.status<>'erased'
  LOOP
    SELECT free_trial_budget_id INTO v_source FROM device_session WHERE id=v_edge.session_id;
    SELECT free_trial_budget_id INTO v_target FROM account WHERE id=v_edge.account_id;
    IF v_source IS DISTINCT FROM v_target THEN
      UPDATE free_trial_budget target SET used=target.used+source.used,
        historical_coverage_complete=target.historical_coverage_complete AND source.historical_coverage_complete
        FROM free_trial_budget source WHERE target.id=v_target AND source.id=v_source;
      UPDATE account SET free_trial_budget_id=v_target WHERE free_trial_budget_id=v_source;
      UPDATE device_session SET free_trial_budget_id=v_target WHERE free_trial_budget_id=v_source;
      DELETE FROM free_trial_budget WHERE id=v_source;
    END IF;
  END LOOP;
  DELETE FROM free_trial_budget budget WHERE NOT EXISTS(SELECT 1 FROM account acc WHERE acc.free_trial_budget_id=budget.id)
    AND NOT EXISTS(SELECT 1 FROM device_session dev WHERE dev.free_trial_budget_id=budget.id);
END $$;
GRANT SELECT,INSERT,UPDATE,DELETE ON free_trial_budget,free_trial_charge,scan_quota_receipt,scan_quota_daily_charge TO n4_app;
-- No reset/rollback of accepted trial use. Stop all old writers before applying.
