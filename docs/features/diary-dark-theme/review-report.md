# Diary dark theme — independent final review
Reviewer family: codex
Spec revision: sha256:a2d4f279312a14896a1b97d6588b536b6437c2769175a3332c8726790d4781a9
Source revision: 8a38ce7911ceb98b5c52968ec3a124f762997cb9
Application revision: 857f770 (no application/package/Dockerfile changes through the source revision above)
Reviewed: 2026-12-09T18:30:39.736963+00:00
Reviewer: /root/diary_final_review; not the implementation or fix author.

## Verdict

READY for the coordinator's controlled release. No unresolved blocker or high-severity finding.
Two concrete defects were reproduced during independent review, fixed by the coordinator, and
independently rechecked. All eight scoped acceptance criteria are met by inspected code and
executed evidence. This review does not itself establish deployment or real-user end-to-end success.

## Scope and method

Read the frozen specification and validation report, all five SPARC roles, OpenSpec proposal/design/
spec delta, project CLAUDE/AGENTS and code-reviewer/security/coding/testing rules. Applied the actual
brutal-honesty-review skill in direct technical mode and its feature-report contract. Inspected the
approved mobile photo mockup and the working mobile capture. Examined both API/frontend diffs,
the preserved loader/date helpers, protected image route, new PostgreSQL/SSR tests and concurrent
snapshot barrier. Read actual unit/type/lint/integration/build/browser logs and terminal receipts;
source hashes were checked against the live checkout before this verdict.

Independent narrow browser reproductions and rechecks used synthetic API data only. The reviewer
changed no product source, database, production configuration or user content. The native calendar
and midnight faults below are genuine app failures; a Linux-specific unsupported Alt+ArrowDown
shortcut encountered while developing the harness was excluded as a test assumption, not filed as
an app defect. No minimum finding count was manufactured.

## Spec conformance

| Criterion | Verdict | Evidence |
|---|---|---|
| AC-diary-dark-theme-1 | met | apps/api/src/diary/get-diary-day.ts computes nullable protected paths with LEFT JOIN in the existing read-only snapshot; tests/integration/diary-photo-metadata.test.ts preserves saved numbers and proves five real SQL calls for both one and eight entries, no storage calls or leaked keys. |
| AC-diary-dark-theme-2 | met | Owner/date/deleted predicates remain server-derived; recognition/device/account activity policy matches scans-photo.ts. Real PostgreSQL tests cover anonymous and same-account access, foreign/inconsistent ownership, inactive caller/stored owner, soft deletion and denial before storage; the owner-predicate mutation was red then restored green. |
| AC-diary-dark-theme-3 | met | Unchanged load-day.ts retires stale requests/JSON/401 recovery. Existing five loader and thirteen date/request checks plus scripts/qa/diary-dark-theme.mjs cover delayed A/B and date bounds. The new SSR regression and scripts/qa/diary-calendar-regression.mjs prove the resolved Moscow-day hydration boundary in both engines. |
| AC-diary-dark-theme-4 | met | day-view.tsx renders actual API totals/streak/items, suppresses unknown mass and escapes labels. Nine original presentation/security tests and final six-profile browser evidence verify actual values, long text, no overflow and readable contrast; approved mockup and working capture were visually inspected. |
| AC-diary-dark-theme-5 | met | protectedDiaryPhoto accepts only the recognition's exact UUID protected relative path. Browser evidence loads a real synthetic JPEG with naturalWidth greater than zero, stable thumbnail layout and no foreign requests; metadata tests separately verify authorization. |
| AC-diary-dark-theme-6 | met | Optional/null/unsafe paths yield a neutral placeholder; onError retires the failed URL. SSR and browser cases cover missing/null/foreign/executable/data paths and a genuine image404 with one request, retained numbers and a usable result link. |
| AC-diary-dark-theme-7 | met | One semantic result anchor with escaped accessible name and no nested interactive controls; final browser evidence covers Enter, touch/mouse and visible focus/44px targets. The calendar center-click defect was fixed and native Chromium popup behavior, right edge, Space and fallback were independently verified. |
| AC-diary-dark-theme-8 | met | Page branches preserve loading/error with retry/invalid/empty and declined-consent hints. Browser fixtures execute these states; empty-state component tests explain explicit saving and retain one capture action without invented records. |

## Findings and closure

### RV-DD-1 — high — resolved: visible calendar action did not open the picker

Trigger: desktop Chromium, click the center of the visible “Выбрать дату” field. The transparent
native input focused while native `:open` remained false. Only its small right-hand indicator
opened the popup. This contradicted the intended effective touch/click target in AC7; the earlier
bounding-box-only assertion could not establish that behavior.

Positive controls established the fault: the same field's right edge and explicit showPicker gave
`:open=true`. The coordinator added a guarded showPicker call on the trusted input click without
preventing the native default. Post-fix Chromium proves open popup for center, indicator and Space,
including absent/throwing showPicker fallback. WebKit proves trusted invocation and no page errors;
its native operating-system popup is not claimed. Regression source:
`scripts/qa/diary-calendar-regression.mjs`; private original `calendar-review.mjs` and
`calendar-center-click.png`; fixed result `calendar-regression/results.json`.

### RV-DD-2 — medium — resolved: midnight SSR max attribute remained on the previous day

Trigger: server renders just before a Moscow-day boundary, client hydrates after it. The initial
unconditional max attribute differed between server and client. React explicitly did not patch
that attribute; after the mount effect, value was2026-12-10 while max stayed2026-12-09 and
rangeOverflow was true. This could prevent choosing the valid current day.

The coordinator restored the deterministic initial guard `max={date===null?undefined:today}`.
The real SSR regression was red before and green after the fix. Independent hydration checks in
Chromium and WebKit now produce value=max2026-12-10, rangeOverflow=false and zero hydration
warnings. Evidence: `tests/unit/diary-day-view.test.tsx`, `scripts/qa/diary-calendar-regression.mjs`,
private `midnight-unit-red.log`, `midnight-unit-green.log`, `calendar-regression/results.json`.

The two findings total three weighted points under the skill's rubric (high2 + medium1). Further
scoped source/security review established no additional defect: the SQL restriction precedes any
storage use, numbers retain existing saved sources, no new model/quota/payment path is added,
React escapes external labels, preview URLs are restricted, and diary-specific CSS is scoped.

## Executed evidence inspected

- 851 unit/guard checks passed; two pre-existing skips. Full TypeScript and ESLint passed;
  executable QA harnesses also received explicit lint/node syntax checks.
- Clean targeted PostgreSQL run:82 tests/11 files passed, including day snapshot concurrency,
  ownership and separately approved lifetime-budget regressions. API author unit:20 passed;
  real owner-predicate mutation failed as intended and byte-restored source passed8/8.
- Final fixed-source browser run:43 scenario groups/6 profiles, Chromium and WebKit at320/375/1280.
  Before/after product hashes match; actual data, URL/image failure, keyboard/pointer, state and
  date cases passed. Main-content computed contrast had no failures.
- Independent focused calendar/midnight harness:exit0, both engines, result described above.
- All three final Docker build logs end in successful versioned images from857f770. No application
  source changed through the reviewed revision. These build results are not deployment receipts.
- Official unmodified scoped traceability/completion/report-revision/criterion-scenarios gates all
  PASS in phase3-gates.log; actual AC file/title coverage exists in05_completion.md.

Private logs/receipts are under `/var/lib/tarelka/diary-pipeline-20261209/`; the report publishes no
user photo, session token, food history, S3 key or secret. Original API/frontend/browser receipt
content was read; a delivered receipt alone was not treated as correctness evidence.

## Limits and release handoff

The browser data and image were synthetic. No real account login, model call, user photo upload,
Cloud.ru deletion, payment, Telegram action or push was performed by this review. Physical iPhone
behavior, screen-reader certification and real-MinIO physical deletion are not established. The
expanded MinIO-dependent suite could not start because its fixture was absent and registries refused
retrieval; it is excluded from the clean82-test result and is not reported passed.

Local HTTP browser contexts remove/bypass CSP for development compatibility. The coordinator must
perform the planned HTTPS production-CSP smoke, health/version checks and backup/rollback controls
after release. Separate lifetime-budget migration and payment readiness remain outside this diary
review. Historical project-wide validation/report debt is not converted into a global pass by the
new feature's explicit scoped gates. Reviewer family is Codex; cross-family Claude review is not
claimed.
