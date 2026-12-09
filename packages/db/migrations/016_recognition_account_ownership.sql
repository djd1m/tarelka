-- Uploads made after login previously omitted recognition.account_id.
-- Repair only identities already established by a linked device session, using
-- the same mapping as linkSessionToAccount; do not infer owners for anonymous
-- sessions, overwrite explicit ownership, or revive erasing/erased accounts.
UPDATE recognition r
SET account_id = ds.account_id
FROM device_session ds
JOIN account a ON a.id = ds.account_id AND a.status = 'active'
WHERE r.device_session_id = ds.id AND r.account_id IS NULL;

-- No diary entries or consent fields are created or changed by this migration.
-- No automatic rollback: clearing known ownership would lose account linkage.
