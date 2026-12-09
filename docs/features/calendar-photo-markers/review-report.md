# Independent calendar review
Reviewer family: codex
Spec revision: sha256:54653d1cb0a6f653b1224fd09c57c7b2c06579764468cbcbab981073c25c5838

Reviewed source: `8c6cbd5db4077db18401d1fc0cef30ad88e9f286`, isolated worktree `/home/tarelka-calendar-review`, 2026-12-09. RUN_ID: `calendar-photo-markers-20261209`; WORK_UNIT_ID: `review`.

**Product behavior is READY for the checked scope. One P2 completion-evidence defect must be corrected before declaring the feature pipeline complete or releasing it.** No P1 product defect was established. This review read the exact specification and its independent validation report, actual API/UI/auth/migration code, tests and author evidence; it does not certify physical iPhone or assistive technology behavior. Review feedback follows observed defects, with no arbitrary minimum finding count.

## Finding

### P2 — completion table fails the mandatory evidence contract

Location: `docs/features/calendar-photo-markers/05_completion.md:15` at reviewed commit.

The `## Criterion coverage` section uses `| Acceptance criterion | Executed evidence |`. The official feature-report contract requires the exact three-column header `| Criterion | Test file | Test title |`, one explicit relative regular-file path and verbatim title per AC. References such as “Same PostgreSQL file” and several inline titles are readable prose, but the deterministic gate cannot resolve them as evidence rows.

Reproduced with the unchanged official p-replicator 1.13.2 checker on a SHA-verified regular-file copy of the current feature:

```text
NOT-ESTABLISHED contour=calendar-photo-markers completion Criterion coverage table missing or malformed detail=header
VERDICT completion=NOT-ESTABLISHED features=1 gaps=0 inconclusive=1
```

Exit code: **2**, not a pass. Log: `/var/lib/tarelka/four-features-20261209/calendar-photo-markers/review-evidence/completion-gate.log`; copied-file digest manifest: `gate-view-sha256.json` in the same directory. The failure is the malformed header, independent of any historical project-wide report debt.

Fix: replace this table with the exact contract, six AC rows, actual explicit test paths and exact titles that occur in those files. Keep the richer supporting evidence in following prose if useful. Include the referenced regular test files in a scoped gate view, verify its hashes against checkout and rerun official `--completion` until it returns 0. No application change is requested by this finding. The product checks below remain valid for the frozen source, while the pipeline cannot honestly be called complete yet.

## Spec conformance

| Criterion | Verdict | Evidence |
|-----------|---------|----------|
| AC-calendar-photo-markers-1 | met | `apps/api/src/routes/diary-photo-days.ts` sets private/no-store and hashes the cookie; `get-photo-days.ts:22` derives the current owner inside one parameterized SQL statement. Independently executed PostgreSQL test `rejects missing/unknown sessions and malformed, duplicate, future or injected months without exposing rows` and owned-month test pass; dates only, 401/404/422 and ignored foreign owner_key checked. |
| AC-calendar-photo-markers-2 | met | `get-photo-days.ts:27` selects DISTINCT Moscow recognition.created_at dates for done/non-NULL-photo rows, with month/today boundaries and no photo file-state predicate. Independently executed PG test `returns only distinct owned done creation days in Moscow, retaining TTL-purged and deleted-diary marks` and `cuts off future Moscow days and includes the new day exactly at midnight` pass. |
| AC-calendar-photo-markers-3 | met | Strict account-only or NULL-account/current-device predicates share the session/status SQL snapshot. Independent real register/login/logout/switch test and three delayed statement cases pass. Own Chromium/WebKit320 run passes real auth-wrapper/BroadcastChannel A→anonymous→B invalidation, unchanged public Telegram flags, late A success/error and page-return refresh. |
| AC-calendar-photo-markers-4 | met | `photo-calendar.tsx` provides native modal, roving grid focus, Monday/Sunday Home/End, clamped month movement, disabled future dates and focus return. Independently executed `SC-CAL-4 keyboard, modal focus, real touch selection and unclipped 44px geometry` passes in Chromium/WebKit320: actual dialog312px, usable grid308px, every day target44×44px, no horizontal clipping. Author hash-matched evidence also covers375/1280. |
| AC-calendar-photo-markers-5 | met | `month-request.ts` aborts/increments generation, rejects malformed or foreign-month payloads and distinguishes errors from empty. Own two-engine browser checks and unit late-success/late-error/cancel cases pass, including same-month old owner. Error/retry and date selection work, no image request is made. SQL is one bounded statement; optional indexes020 and actual author EXPLAIN evidence are consistent with that predicate. |
| AC-calendar-photo-markers-6 | met | Own narrow browser suite passes production CSP/no-image/error/empty states plus earliest-date/leap/Moscow-return-midnight contexts; independent diary render unit tests pass. Existing day loader and calorie/quota/consent calculations are unchanged. Author hash-matched full unit/build/lint/typecheck and diary regression evidence was inspected. Physical iPhone/assistive technology and integrated production release remain explicitly unclaimed; completion table contract requires the P2 correction above. |

## Independent execution

All review evidence lives under `/var/lib/tarelka/four-features-20261209/calendar-photo-markers/review-evidence/`. Product source was not modified.

- Installed this worktree's own dependencies using Node 22.23.5 and `npm ci`; no other worktree dependencies/dist outputs were written.
- PostgreSQL: `npm run test:integration -- tests/integration/calendar-photo-markers.test.ts` against the allocated isolated `n4_test` on localhost32775 passed **7/7**, log `postgres.log`. This exercises the actual Fastify route, registration/login/logout and SQL; the delayed-query wrapper waits before the real statement rather than substituting an already-resolved owner. Switch, logout and erasing commits before statement execution are observed by that statement.
- Units: calendar markers, auth lifecycle, diary rendering, Telegram auto login and Telegram browser tests passed **34/34 in five files**, log `unit.log`. Coverage includes BroadcastChannel constructor/postMessage failure, local auth progress, no rebroadcast and subscription cleanup.
- Independently built the frozen web source with its own packages. An initial direct web-only build lacked the shared package output; the required shared build followed by web build passed (`shared-build.log`, `web-build-final.log`). This was build-order setup, not an ignored product failure.
- Browser: own production web build on127.0.0.1:4296 behind an owned HTTPS proxy on4297. The actual production CSP including upgrade-insecure-requests was retained; only self-signed certificate validation was bypassed. All APIs/Telegram responses were synthetic. Derived runner `narrow-calendar-review.mjs` changes only profile widths to320 and reported profile count to2; its derivation/hash is in `browser-runner-derivation.json`.
- Browser result: **16 named scenarios passed**: two full320px profiles (Chromium/WebKit), plus six additional earliest/leap/Moscow-return-midnight contexts. `browser/results.json` and `browser.log` retain results. Both engines have no pageerror/hydration messages in the full profiles; geometry records show dialog312px, client/scroll310px and each day44×44px. Keyboard/tab wrapping, touch selection, future bounds, marker/today/selected combination, old responses/errors, auth invalidation, error/retry/empty and no image calls are asserted. The320px screenshot was also visually inspected.
- The first own browser attempt reached `/settings` without mandatory web environment configuration, correctly causing the existing server configuration refusal; it was stopped, its logs preserved as `browser-unconfigured.log` and `web-server-unconfigured.log`, then rerun with synthetic required settings and a dead local API address. The final strict run passed; no errors were filtered out. No real API/storage/model/email/payment endpoint was used.
- All owned review web/proxy processes were stopped after checks. No push, merge, production migration or deployment occurred.

## Source and author-evidence verification

The author's `implementation-evidence/final-sha256.txt` was independently checked against this frozen checkout: **1,015 files compared, zero mismatches**, retained in `author-hash-comparison.json`. `reviewed-source-sha256.json` additionally binds the19 directly reviewed source/test/spec/validation/completion files.

Inspected author logs substantiate860 unit/guard passes with2 skips in96 files,36 targeted PostgreSQL tests, lint/typecheck and all-workspace build,36 calendar browser scenarios and43 adapted diary browser scenarios. These broader runs are author evidence, not reruns claimed by this reviewer. Their source hashes match. The existing diary browser harness now seeds consent before one navigation, avoiding its previous immediate goto/reload teardown; the strict pageerror assertion remains. The targeted independent checks above are additional evidence rather than a blanket repetition of that full suite.

SQL review confirms lower/upper timestamptz bounds, Moscow creation date, exclusion of future calendar days and distinct dates, and strict durable ownership. No S3/getPhoto/HTTP dependency is used by the marker query. Migration020 contains only partial indexes matching done/photo ownership paths. Author `query-plan.log` shows both indexes with date ranges in Index Cond over20,001 temporary synthetic recognitions, with migration020 journaled only on the allocated test DB. This is query-plan evidence, not a production latency claim.

Ordinary TTL purge only changes photo file_state and retains rows, so no join/filter accidentally removes a retained marker. Deleted diary entries are not queried. Existing login migration of NULL account ownership is reused. Account erasure is checked by current active status; no legacy same-device fallback broadens account ownership. The single statement eliminates the avoidable auth-read/data-read gap; normal statement-snapshot semantics do not promise to revoke an already-started response retroactively.

The auth channel transmits only a null invalidation and is nonpersistent. Email and both Telegram mutation paths notify before/after changes. Constructor, postMessage and close failures do not block auth; listeners are unsubscribed and receiving does not rebroadcast. Calendar lifecycle cancellation covers blur/hidden/pagehide/pageshow and every reopen; device ID, unchanged cookie and public `/auth/me` flags are not identity cache keys. An arbitrary server-side relink while a visibly open document receives no auth/lifecycle signal remains undetectable until its next request/open/return, as already disclosed in completion. This implementation does not claim server push.

## Limits and disposition

Six product criteria are met within the documented test scope. The only established P2 is the malformed completion coverage artifact; fix and rerun its official gate before pipeline completion/release. There is no request to weaken tests or change product scope.

The W3C APG reference remains interaction guidance, not accessibility certification. Viewport/touch emulation does not prove a physical iPhone or assistive technology session. Root integration owns coherent builds, backup, additive production migration, final integrated checks and authorized HTTPS production smoke. This report is bound to the exact specification digest and frozen source above; material code/spec changes require appropriate re-review.
