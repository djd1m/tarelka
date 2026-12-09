# Diary date selection — 2026-12-09

Changing the selected date previously started an independent fetch without canceling or retiring the previous request. A delayed empty response could replace a populated newer selection while the heading still showed the chosen date.

The day loader now cancels the previous request and checks the current generation after each asynchronous step, including session recovery and JSON parsing. Unmounting cancels outstanding work. Only the current request may update the day or its error state; a stale 401 cannot create a replacement device session.

The diary includes a native date picker for jumping to older dates, links to recognition/settings, and an empty-day explanation that a meal is added using “в дневник” on its recognition result. No historical data is automatically saved, no consent decision is inferred, and no new API or storage behavior is introduced. Photos in object storage and saved dated diary entries are separate records.

## Verification

- Reproduced on the previous public frontend with browser-only API fixtures: today populated, previous day delayed/empty, next selected older day populated; the old response finally displayed an empty list under the populated day's heading.
- Five loader regression checks cover that race even when a fetch implementation ignores abort, stale 401, delayed JSON parsing, cancellation/late errors, and the existing exactly-once session-recovery retry.
- The loader checks and existing date/confirm checks passed: 25 tests. TypeScript and ESLint passed.
- Chromium desktop and WebKit with an iPhone profile passed the slow-empty/fast-populated race, a direct date-picker jump, and a 320px no-overflow check with no page errors.
- Browser checks use synthetic meal data and intercept API requests. They do not authenticate a user, load real meals, or invoke recognition. Local development checks remove the development CSP header because WebKit otherwise upgrades loopback HTTP assets to HTTPS; production CSP is a separate release check.

This change does not merge unrelated accounts or restore unsaved photos into a diary. Existing ownership, consent and persistence must be assessed separately when diagnosing a particular empty diary.
