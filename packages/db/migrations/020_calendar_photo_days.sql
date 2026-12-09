-- Bounded photo-day lookup; ordinary TTL purge retains recognition/photo metadata.
-- Rollback: DROP INDEX recognition_photo_days_account; DROP INDEX recognition_photo_days_device;
CREATE INDEX recognition_photo_days_account ON recognition (account_id, created_at)
  WHERE status = 'done' AND photo_id IS NOT NULL;
CREATE INDEX recognition_photo_days_device ON recognition (device_session_id, created_at)
  WHERE status = 'done' AND photo_id IS NOT NULL AND account_id IS NULL;
