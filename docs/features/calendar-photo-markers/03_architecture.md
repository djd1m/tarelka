# Architecture and ownership

Existing Fastify diary route/service, PostgreSQL, Next client. New isolated files: API diary/get-photo-days.ts + route registration, frontend diary/photo-calendar.tsx + month-request.ts, scoped diary-calendar CSS and meaningful tests. Root integration handles server.ts/globals.css if conflicts; single writer per worktree. No external calendar library, storage call or new actual food data.

Optional additive migration020 adds only bounded-query indexes; email reserves018, partner019. Owners: calendar implementer product/test files in isolated branch; root docs/release/integration; independent reviewer no product edits.

Actual scan transfer updates recognition.account_id via link-session-to-account. API uses stricter current-owner boundaries than legacy same-device photograph access. TTL purge updates photo.file_state, retains photo row/id; marker does not inspect file_state. Account erasure deletes recognitions after physical purge but inactive account is hidden immediately.

Keyboard model informed by W3C APG Date Picker Dialog example: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/examples/datepicker-dialog/ (read2026-12-09). Example is illustrative, not production certification; use semantic HTML/native dialog and verify real interactions. Do not copy its sample date, CSS or pretend screen reader/physical iPhone execution.
