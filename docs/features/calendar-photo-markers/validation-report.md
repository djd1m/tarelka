# Requirements Testability Analysis
Spec revision: sha256:54653d1cb0a6f653b1224fd09c57c7b2c06579764468cbcbab981073c25c5838

Date: 2026-12-09. Validator: independent Codex unit `/root/calendar_photo_markers_validate`; not the PLAN author. Input commit: `46163af`. RUN_ID: `calendar-photo-markers-20261209`; WORK_UNIT_ID: `validate`.

Verdict: **READY for implementation, with the two implementation caveats below.** One feature story, six acceptance criteria, no requirements blockers. This is requirements validation; no feature implementation, PostgreSQL test, browser test, physical iPhone test, or assistive technology session has passed at this phase.

## Scope and evidence

Read `00_brief.md`, all five SPARC documents, the calendar OpenSpec change, project `CLAUDE.md`, project security-patterns and feature-navigator, applicable lifecycle/receipt rules, and requirements-validator with its scoring-system and feature-report-contracts references. The explicit current implementation authorization supersedes earlier backlog mockup approval wording. A dot is an authorized routine design choice.

The feature's user value is concrete: identify days with recognized food photographs while retaining ordinary diary date selection. Authentication, storage metadata, dates and UI races are relevant; payment, model calls, new consent writes and public sharing are outside this change.

Source cross-checks at the input commit:

- `apps/api/src/routes/diary.ts`: session-derived owner, private/no-store reads, 401 missing session and 404 inactive account are existing conventions.
- `apps/api/src/auth/link-session-to-account.ts`: NULL-account recognitions are transferred to the linked account; established recognition account ownership is retained. `apps/api/src/routes/auth-email.ts` logout detaches the session without changing its device ID/cookie.
- `apps/recognizer/src/photo/purge-expired.ts`: successful object removal updates `photo.file_state='purged'`; it does not delete the photo or recognition rows. `packages/db/migrations/001_init.sql` also documents retained photo metadata. The marker must survive ordinary TTL purge, without promising an accessible image.
- Recognition `created_at` is an insertion timestamp; `apps/api/src/routes/scans.ts` inserts the photo and recognition on admission. `apps/recognizer/src/compute/terminal-status.ts` rejects scans with no matched food, supporting the existing `done` food-recognition predicate. `photo_id IS NOT NULL` is additionally explicit.
- Account erasure is separate from ordinary TTL: `apps/recognizer/src/consent/erasure-job.ts` removes owned records after object purge; the new route must reject inactive accounts immediately rather than await erasure completion.

## Criterion scenarios

| Criterion | Scenario |
|-----------|----------|
| AC-calendar-photo-markers-1 | SC-CAL-1 Owned month; SC-CAL-V1 Authentication and input rejection; SC-CAL-V2 Cross-owner injection attempt |
| AC-calendar-photo-markers-2 | SC-CAL-2 Date meaning; SC-CAL-V3 Month and retention boundaries |
| AC-calendar-photo-markers-3 | SC-CAL-3 Identity lifecycle; SC-CAL-V4 Identity change with an in-flight reply |
| AC-calendar-photo-markers-4 | SC-CAL-4 Calendar interaction; SC-CAL-V5 Keyboard and narrow-screen boundaries |
| AC-calendar-photo-markers-5 | SC-CAL-5 Request ownership; SC-CAL-V4 Identity change with an in-flight reply; SC-CAL-V6 Network and malformed reply recovery |
| AC-calendar-photo-markers-6 | SC-CAL-6 Release regressions; SC-CAL-V3 Month and retention boundaries; SC-CAL-V6 Network and malformed reply recovery |

All six declared AC IDs are covered; there are no undeclared rows. These are scenario obligations, not claims that tests already exist.

## Scoring and blocking floor

One bounded story is analyzed, with six AC slices rather than six artificial independent stories. Base score: **96/100** (INVEST 50 + SMART 26 + Quality 20). Average: 96/100. Blocked stories: 0. Security modifier: +5; growth traceability modifier: +5, recorded outside the 100-point base as required by the rubric. These modifiers do not override the floor or substitute for feature tests.

| INVEST criterion | Points | Evidence |
|---|---:|---|
| Independent | 8/8 | Existing session/scan/diary boundaries; feature can ship without email/partner changes. Migration 020 is reserved separately. |
| Negotiable | 8/8 | API/UI behavior fixed, component implementation, CSS and optional indexes open. No new owner approval is required for the dot. |
| Valuable | 10/10 | Brief/proposal identify the missing visible indication of photograph days in the diary picker. |
| Estimable | 8/8 | One month endpoint, isolated calendar/request state, additive optional indexes and named validation layers. |
| Small | 8/8 | Bounded diary addition, no schema entity, storage service, quota or payment redesign. |
| Testable | 8/8 | Six explicit Given/When/Then criteria, quoted below, have observable results and named scenarios. |

| SMART criterion | Points | Evidence |
|---|---:|---|
| Specific | 6/6 | Exact owner predicates, status/photo filter, timezone and creation timestamp; explicit keyboard/errors. No undefined “fast/easy/secure” claim. |
| Measurable | 4/8 | Single monthly query, 2020..today, viewport/browser matrix and minimum 44 CSSpx are measurable; narrow-screen dimension wording allows an exception without a numeric fallback, so partial credit. |
| Achievable | 6/6 | Native dialog and existing DB/API/client stack; a 308px usable grid can fit inside a 320px viewport with an explicit border/padding budget. |
| Relevant | 5/5 | Every AC supports owned marker display or preserves diary date choice. |
| Time-bound | 5/5 | Server refresh on each open, clearing on identity change, latest-request acceptance and immediate inactive-account denial give event timing. No API latency SLA is claimed. |

| Quality criterion | Points | Evidence |
|---|---:|---|
| Traceability | 10/10 | This report, `## Criterion scenarios`, maps every AC to named BDD scenarios. |
| Completeness | 10/10 | Happy path, errors, lifecycle/race/calendar boundaries appear in the actual ACs below, FR clauses and additional BDD obligations. |

Non-zero Testable and Completeness are grounded in these actual excerpts from `01_specification.md`, respective AC headings:

| Criterion | Quoted acceptance result |
|---|---|
| AC-calendar-photo-markers-1 | “видны только его даты; owner_key из запроса не используется; неактивный владелец ничего не раскрывает.” |
| AC-calendar-photo-markers-2 | “отмечен день приёма; failed/refused/queued и будущее не отмечены; несколько done дают одну дату; purged файл не убирает дату.” |
| AC-calendar-photo-markers-3 | “A получает перенесённый день один раз; B/аноним после выхода не видят день A; erasing/erased не видны; удаление записи дневника не уничтожает факт снимка.” |
| AC-calendar-photo-markers-4 | “фокус/выбранная дата/запрос дня корректны; будущие недоступны; marker/today/selected различимы текстом и формой; горизонтального overflow нет.” |
| AC-calendar-photo-markers-5 | “остаются маркерыB; сеть/ошибка показывает «Не удалось загрузить отметки» и повтор, даты доступны; обращений к фото/S3 нет.” |
| AC-calendar-photo-markers-6 | “пустота отличается от ошибки; контент выбранного дня соответствует прежнему API, текущая дата/диапазон корректны без hydration warning; никаких вымышленных блюд/снимков нет.” |

Testable=8, Completeness=10 and Traceability=10 are all non-zero with artifacts; no blocking floor applies. This validates clarity and coverage, not implementation conformance.

## Additional BDD obligations

Existing SC-CAL-1..6 in the specification remain the primary success/error/edge scenarios. The following explicit expansions make their security and boundary obligations executable without changing product scope.

```gherkin
Scenario: SC-CAL-V1 Authentication and input rejection
  Given missing and unknown cookies, an inactive linked account, and a valid owner
  When photo-days is requested with each caller and malformed, duplicate, future or out-of-range month inputs
  Then missing and unknown sessions receive 401 and the inactive account receives 404
  And invalid month inputs receive 422 without photo-day data
  And a valid bounded month receives only owned dates with private, no-store

Scenario: SC-CAL-V2 Cross-owner injection attempt
  Given two anonymous owners and two accounts with disjoint recognition days
  When a caller supplies another owner_key or SQL or script text in the month parameter
  Then no foreign dates, photo identifiers, storage keys or signed URLs are exposed
  And injected month input is rejected without changing stored rows or executing input
  And owner_key never broadens the server-derived ownership predicate

Scenario: SC-CAL-V3 Month and retention boundaries
  Given leap February, December rollover, Moscow month-end admissions and later completion timestamps
  And done scans with NULL photo_id, failed, refused, queued, duplicates and a TTL-purged photograph
  When one allowed month is requested at Moscow midnight
  Then only distinct done non-NULL-photo creation dates in that month through Moscow today are returned
  And EXIF, finished_at, eaten_on and file_state do not move or remove an eligible marker
  And a deleted diary entry does not remove its surviving recognition marker

Scenario: SC-CAL-V4 Identity change with an in-flight reply
  Given a request begun for account A on a device whose cookie survives logout
  When the owner becomes anonymous or account B and A's reply or error completes later
  Then A's markers and errors are cleared and cannot reappear for the new owner
  And returning to or reopening the calendar refreshes from the current server identity
  And login transfer contributes its dates once without device-based expansion to another account

Scenario: SC-CAL-V5 Keyboard and narrow-screen boundaries
  Given the calendar at 320, 375 and 1280 CSSpx in Chromium and WebKit
  When opening by Enter or Space, using arrows, Monday Home, Sunday End and PageUp or PageDown
  Then focus moves on real dates, short-month targets clamp, and one grid date is in the Tab sequence
  And Tab and Shift-Tab stay in the modal and Escape restores trigger focus
  And selection closes the modal and loads the chosen diary date
  And 2020 and today bounds prevent invalid selection or navigation
  And marker, selected, today and keyboard focus remain distinguishable together
  And measured day button rectangles and overflow are reported honestly at 320 CSSpx

Scenario: SC-CAL-V6 Network and malformed reply recovery
  Given a network rejection, server 5xx or malformed successful month payload
  When the calendar opens or retries without changing the selected diary date
  Then an explicit load error and retry remain available and date selection still works
  And unknown data is never displayed as a successful empty month
  And after retry success the error is replaced only by the matching current request
  And closing, reopening and unmounting prevent old replies or errors from restoring state
```

The new endpoint is a read route, not an auth endpoint; an additional brute-force/rate-limit mechanism is not introduced here. Existing global frequency controls remain applicable. Auth bypass, injection and cross-owner attempts are mandatory as above. Data protection is specific: dates only, private/no-store and no persisted client marker cache or storage access. No new secrets/webhooks exist. Security modifier +5.

Growth seed applicability was checked rather than inferred from feature type: `docs/product-discovery-brief.md` has seven FR-GROWTH rows, all traced or explicitly rejected in `docs/Specification.md`; `node /home/.claude/hooks/check-growth-trace.cjs .` returned 0 for all seven. Modifier +5 proves preservation of obligations, not implementation or legal compliance.

## Implementation caveats and release conditions

1. **320px geometry:** FR4 calls the dialog 308px while refinement budgets a 308px grid within a 320px viewport. Seven 44px columns already consume 308px; positive border/padding on an outer 308px box cannot satisfy that simultaneously. Treat 308px as usable grid width and budget at most 12px total surrounding space, or report a measured justified exception as the specification already allows. Do not silently clip, shrink all buttons and claim 44px, or label geometry passed from screenshots alone. This is a bounded implementation tradeoff, not a missing owner decision.
2. **Identity lifecycle:** current logout retains the device ID/cookie. A generation keyed only by device session is insufficient for FR3/5. Invalidate markers and pending work on actual identity changes and calendar return/reopen; test A→anonymous→B and late success/error, including an independently changing session. Do not reuse legacy access-by-original-device fallbacks for account-owned recognitions. Existing auth APIs do not magically supply a reactive owner epoch to the diary.

Also required by the existing specification: bound the parameterized SQL with timestamptz Moscow month start/end, exclude future dates within the current month, preserve error/empty/loading distinctions, and avoid a full-history query or storage fetch. If indexes are added, inspect the real plan and journal the additive migration; a reservation is not an applied migration. Avoid stale caller authorization if status/link changes during a read; tests should exercise the actual route/session path, not only a stubbed service owner.

The [W3C APG Date Picker Dialog example](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/examples/datepicker-dialog/) was independently opened on 2026-12-09. Its focus, grid and modal guidance supports the planned interaction model; it explicitly warns about production suitability and browser/assistive technology gaps. It is not certification. Monday/Sunday is this product's week convention. Browser emulation cannot stand in for a physical iPhone or assistive technology session; any unexecuted combination remains a disclosed release limitation.

No additional approval is requested. Independent implementation/review, actual isolated PostgreSQL owner/date/lifecycle cases, browser keyboard/error/race/geometry cases, standard lint/typecheck/build and existing diary regressions remain necessary before release. `05_completion.md` must eventually name actual regular test files and executed test titles for all six ACs; no completion gate is asserted now.

## Deterministic requirements gates

Official script: `/var/lib/tarelka/diary-pipeline-20261209/tools/p-replicator-1.13.2/package/scripts/check-pipeline-gaps.sh`; both explicit role-map arguments use `/home/.claude/commands/feature.md` and `/home/.claude/skills/sparc-prd-mini/SKILL.md`.

- OpenSpec: Node 22 `/root/.npm/_npx/52027bd8fc0022aa/node_modules/node/bin/node` with `/root/.npm/_npx/f30a47b54c7bed6c/node_modules/@fission-ai/openspec/bin/openspec.js validate calendar-photo-markers --strict` returned 0: valid.
- Full checkout `--traceability` returned 0: project and 15 feature contours pass; calendar has 14 requirement references and 14 algorithm claims, no missing/orphan claims. This is document linkage, not proof of algorithm quality or behavior.
- Full checkout `--report-revision --criterion-scenarios` returned 2: report-revision NOT-ESTABLISHED (2 gaps, 8 inconclusive) and criterion-scenarios NOT-ESTABLISHED (0 gaps, 8 inconclusive), across 15 feature contours. These historical report failures are not passed or waived by this feature validation.
- A scoped view at `/var/lib/tarelka/four-features-20261209/calendar-photo-markers/validation-evidence/gate-view` contains ordinary copies of only the current feature Markdown files, verified against checkout SHA-256 digests in the adjacent `sha256-manifest.json`. Official `--traceability --report-revision --criterion-scenarios` returned 0 for this one feature: all three PASS, 0 gaps, 0 inconclusive. The view and logs are evidence, not replacements for repository files or a claim that historical gates passed.
- Exact command outputs and exit codes are retained at `/var/lib/tarelka/four-features-20261209/calendar-photo-markers/validation-evidence/{global-traceability.log,global-report-gates.log,scoped-report-gates.log,gate-results.json}`. The terminal receipt identifies the final report commit and specification digest.

Specification bytes were not edited by this validator. Any later specification edit invalidates this exact-revision judgment and requires revalidation.
