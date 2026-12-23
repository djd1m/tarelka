-- Existing daily schedules stay unchanged. One-shot deadlines are absolute instants.
SET LOCAL lock_timeout = '3s';
ALTER TABLE pwa_schedule
  ADD COLUMN mode text NOT NULL DEFAULT 'daily' CHECK (mode IN ('daily','once','weekdays')),
  ADD COLUMN once_at timestamptz,
  ADD COLUMN requested_at timestamptz,
  ADD CONSTRAINT prevent_once_reschedule CHECK (mode <> 'once' OR next_due_at IS NULL OR next_due_at = once_at),
  ADD CONSTRAINT one_time_deadline CHECK ((mode='once') = (once_at IS NOT NULL));
ALTER TABLE pwa_dispatch DROP CONSTRAINT pwa_dispatch_terminal_reason_check,
  ADD CONSTRAINT pwa_dispatch_terminal_reason_check CHECK (terminal_reason IN (
    'revoked','stale_preferences','expired','quiet','paused','cooldown','daily_cap',
    'subscription_expired','provider_gone','provider_auth','provider_rejected','retry_exhausted',
    'network_unknown','lease_lost','erased','disabled','already_logged'));
