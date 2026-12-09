-- A server-visible device session is one browser/SW container. Lost bootstrap
-- Set-Cookie may create bounded unbound rows, but never concurrent active rows.
-- Fail closed if unexpected legacy duplicate active rows exist: no silent winner,
-- admission-history deletion or preference/identity transfer in a migration.
CREATE UNIQUE INDEX pwa_one_active_per_session ON pwa_installation(device_session_id) WHERE state='active';
