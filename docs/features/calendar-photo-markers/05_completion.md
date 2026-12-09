# Completion

Implementation complete in the isolated feature branch on 2026-12-09; independent review and release remain pending. Frozen specification SHA-256: `54653d1cb0a6f653b1224fd09c57c7b2c06579764468cbcbab981073c25c5838`.

The diary date button now opens a native modal dialog with a Monday calendar grid. The restrained dot, selected fill and today border have separate semantics; accessible date names include the marker. Dates remain selectable while marks load or fail. Arrows, Monday/Sunday Home/End, clamped PageUp/Down, one grid tabstop, Tab wrapping and Escape focus return are implemented. The parent diary preserves the existing day loader and refreshes Moscow today at midnight and page return, without changing the selected historical date.

`GET /api/v1/diary/photo-days?month=YYYY-MM` returns `{data:{month,days},meta:{timezone}}` with `private, no-store`. One parameterized statement reads current session binding, active account status and the bounded month together. Linked ownership is account-only; anonymous ownership requires both NULL account and the current device. Eligible recognitions are distinct `done` non-NULL-photo creation days in Moscow. Completion time, diary date, diary deletion and photo file state do not determine the mark. No storage client, photo URL or image request is used to calculate marks.

Migration `020_calendar_photo_days.sql` adds the two partial recognition indexes; versions 018/019 remain reserved for the other feature branches. It was applied and journaled only on the allocated isolated PostgreSQL (`n4_test`, localhost port 32775). An actual `EXPLAIN (ANALYZE, BUFFERS)` over 20,001 temporary synthetic recognitions used `recognition_photo_days_account` and `recognition_photo_days_device`, with date ranges in the index conditions; the plan fixture transaction was rolled back. This is query-plan evidence, not a production latency promise.

## Criterion coverage

Each test path below is a real regular file. Titles are exact executed test/scenario titles; browser scenarios were executed in Chromium and WebKit at 320, 375 and 1280 CSSpx.

| Acceptance criterion | Executed evidence |
|---|---|
| AC-calendar-photo-markers-1 | `tests/integration/calendar-photo-markers.test.ts` — `returns only distinct owned done creation days in Moscow, retaining TTL-purged and deleted-diary marks`; `rejects missing/unknown sessions and malformed, duplicate, future or injected months without exposing rows` |
| AC-calendar-photo-markers-2 | Same PostgreSQL file — `returns only distinct owned done creation days in Moscow, retaining TTL-purged and deleted-diary marks`; `cuts off future Moscow days and includes the new day exactly at midnight`. `tests/unit/calendar-photo-markers.test.ts` — `bounds Moscow leap months, year rollover and the current-day cutoff` |
| AC-calendar-photo-markers-3 | Same PostgreSQL file — `moves anonymous marks on real login, hides them after logout/switch on the same cookie and rejects inactive accounts`; `reads fresh session binding/status when switch commits before the data statement` (also `logout`, `erasing`). `scripts/qa/diary-calendar-regression.mjs` — `SC-CAL-3 same-cookie A→anonymous→B invalidation, identical Telegram flags and late A success/error; page return refresh` |
| AC-calendar-photo-markers-4 | `scripts/qa/diary-calendar-regression.mjs` — `SC-CAL-4 keyboard, modal focus, real touch selection and unclipped 44px geometry`. All measured day targets are at least 44×44 CSSpx; at 320px the usable grid is 308px in a 312px dialog, without clipping. Selected/today/marker together are checked as well. `tests/unit/calendar-photo-markers.test.ts` — `moves Monday/Sunday, clamps short months and respects the selection boundaries` |
| AC-calendar-photo-markers-5 | `scripts/qa/diary-calendar-regression.mjs` — `SC-CAL-5 latest visible month survives late old success and error`; `SC-CAL-5/6 network, 5xx and malformed replies remain errors; retry, empty and date choice stay distinct`. `tests/unit/calendar-photo-markers.test.ts` — `keeps the newest month when an aborted old success completes` (also `error`); `cancels a same-month old owner on close/auth change and distinguishes retryable error from empty` |
| AC-calendar-photo-markers-6 | `scripts/qa/diary-calendar-regression.mjs` — `SC-CAL-6 Moscow midnight hydration, earliest date and leap-month keyboard boundaries`; `SC-CAL-6 production CSP hydration and no image requests`. `scripts/qa/diary-dark-theme.mjs` — `SC-DD-3 Latest selected Moscow date wins`, plus existing diary presentation, error/empty/consent/photo cases. `tests/unit/diary-day-view.test.tsx` — `keeps the initial diary HTML stable across Moscow midnight`. `tests/integration/web-diary-route.test.ts` — `несёт ссылку возврата к камере` verifies the actual camera href and current copy |

## Verification

Evidence directory: `/var/lib/tarelka/four-features-20261209/calendar-photo-markers/implementation-evidence/`.

- Node 22.23.5 from the assigned binary was placed first in PATH before this worktree's own `npm ci`; no root worktree dependencies or build outputs were changed.
- Full unit/guard suite: 860 passed, 2 skipped, 96 files. Calendar/auth unit additions: 9 tests. Moscow-day refinement also has the focused 21-test diary/calendar run.
- Targeted PostgreSQL/API, diary-consistency and built-web integration suite: 36 passed in 6 files, including 7 calendar tests. The built-web camera regression was updated from obsolete text to the actual camera link; its behavior check remains.
- Typecheck, lint and all-workspace production build passed. Existing Next ESLint-plugin detection warning remains a build warning.
- Calendar browser runner: 6 full viewport/browser profiles and 6 additional lower/leap/midnight contexts, 36 named scenarios. Old native input assertions were replaced with actual modal/date interactions and retained actual day-request checks.
- Existing diary browser runner: 6 profiles, 43 scenarios, including delayed day-response ownership, today action, errors/empty/consent and photo restrictions. WebKit exposed a harness double-navigation race: consent was set after goto, followed by an immediate reload that tore down a just-mounted day fetch. Consent is now set before a single navigation; the final six-profile rerun passed with the strict pageerror assertion intact. No resource errors were filtered out.
- Browser runs used the built production web server behind an isolated loopback HTTPS proxy. Real production CSP, including `upgrade-insecure-requests`, was retained; only self-signed certificate validation was bypassed. No product CSP was weakened. API and Telegram-network responses were synthetic, with no real auth, photos, S3, model, email, push, cart or payment calls.

## Lifecycle and limits

Each open starts fresh. Abort plus generation ownership prevents late success/error from restoring old markers, including the same month after an owner change. Marks and in-flight work clear on auth mutation, blur, hidden document, pagehide and pageshow; returning/reopening reads current server ownership. Email and both Telegram login paths emit tokenless, nonpersistent local/BroadcastChannel invalidations before and after mutations. Optional BroadcastChannel failure cannot block authentication (`tests/unit/auth-lifecycle.test.ts`, both throwing constructor and postMessage cases); receiving a broadcast never re-emits it.

This is lifecycle invalidation, not a global authentication architecture or server push. Arbitrary server-side relinking while the same document remains visibly open and receives no lifecycle/auth signal cannot be detected until the next open/return/request. In clients that block BroadcastChannel, ordinary tab blur/visibility/navigation/reopen and same-document auth signals provide refresh. Public `/auth/me` flags, email and unchanged device IDs are never used as identity cache keys. API authorization always comes from a fresh statement snapshot.

Screenshots and emulated touch do not prove physical iPhone or assistive technology behavior. Those sessions and independent spec-bound review remain release work. No push, merge, production migration or deployment was performed. Root integration owns coherent builds, backup, additive production migration, authorized release and real HTTPS production smoke; rollback retains the additive indexes.
