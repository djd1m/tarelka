# Requirements Testability Analysis
Spec revision: sha256:a2d4f279312a14896a1b97d6588b536b6437c2769175a3332c8726790d4781a9
Reviewer family: codex
Source revision: d966c9b (PLAN author commit526a476), feature diary-dark-theme.
Date: 2026-12-09. Phase2 VALIDATE; independent reviewer did not author the plan.

## Summary

- Stories analyzed: 3. Acceptance criteria: 8, each with a named BDD scenario.
- Base weighted average: 94.3/100; security-adjusted average: 96.0/100.
- Verdict: READY. Blocked requirements: 0. No blocking floor triggered.
- Product implementation, actual PostgreSQL/browser checks, review and release are still pending.
- Review is scoped to the new diary change. Historical project-wide report gaps are not graded passed.

## Inputs and method

Read `01_specification.md`, `02_pseudocode.md`, `03_architecture.md`,
`04_refinement.md`, `05_completion.md`, OpenSpec proposal/design/spec delta;
project CLAUDE/AGENTS and approved `docs/mockups/diary-dark-2026-12-09/photos.html` plus
`mobile-with-photo.png`. Checked current diary route/get-day, frontend diary-request/load-day,
protected scans-photo route and photo-url resolver. Source includes the earlier lifetime-quota
merge; this review does not certify that separate feature.

Applied `/home/.claude/skills/requirements-validator/SKILL.md`, scoring-system and
feature-report-contracts references. The mandatory testability/completeness/traceability floors
are bound to actual AC text and the table below. This is a requirements assessment, not a
runtime security audit or a claim that source code already satisfies the plan.

## Results

| Story | Title | INVEST | SMART | Quality | Base | Security bonus | Final | Status |
|---|---|---|---|---|---|---|---|---|
| US-DD-1 | Actual day values in approved visual hierarchy | 50/50 | 23/30 | 20/20 | 93/100 | +0 | 93/100 | READY |
| US-DD-2 | Private recognizable meal photo and resilient result access | 50/50 | 25/30 | 20/20 | 95/100 | +5 | 100/100 | READY |
| US-DD-3 | Date selection and unambiguous accessible actions | 50/50 | 25/30 | 20/20 | 95/100 | +0 | 95/100 | READY |

## Scoring evidence

All stories have I8/N8/V10/E8/S8/T8. The API/UI dependency is an explicit stable optional DTO
contract that can be developed with fixtures; no new DB entity/provider/decision blocks it.
Implementation details remain negotiable within the owner-approved visual sources and privacy
invariants. Each scope is bounded to the existing diary, not an entire account/payment redesign.

For SMART, US-DD-1 has Specific4/6: “показатели не выглядят как кнопки” retains a visual judgement,
but approved mockups plus filled/outlined actions and noninteractive semantic checks constrain it.
US-DD-2 and3 have Specific6/6. All have Measurable8/Achievable6/Relevant5. Time-bound is0/5:
no numeric response-time target is stated. The plan correctly avoids inventing latency promises;
explicit event ordering and latest-request ownership remain testable without such an SLO.
No missing AC or absent traceability is hidden by the otherwise high average.

All have Traceability10 via `## Criterion scenarios` in this report and Completeness10 via the
happy/error/edge AC text and additional security variants below. Quote evidence for T/Completeness:

- US-DD-1, AC4: “значения совпадают с API, нет выдуманной цели/времени/нулевой массы”;
  AC4 also requires contrast/overflow checks at the named widths/engines. AC8: “показано
  соответствующее состояние” for loading/error/invalid/empty, so actual-data UI includes failure paths.
- US-DD-2, AC1: “возвращаются обе записи с прежними числами, первая с защищённым относительным путём,
  вторая с `photo_url = null`”; AC2: “чужой GET фото возвращает такой же404 как несуществующий”;
  AC6: “нейтральная заглушка без значка сломанного изображения ... бесконечных повторов загрузки нет”.
- US-DD-3, AC3: “выбранный день и записи остаются B после ответа A”; AC7: “одна ссылка открывает
  правильный `/result/<recognition_id>` ... сенсорные области не меньше44×44 CSS px”;
  AC8 provides unavailable/error/empty/consent cases. Literal spacing above is editorial;
  exact normative text remains in the hashed specification headings AC3/7/8.

The +5 security bonus applies only to US-DD-2, the new private-image contract: owner from server
session, no foreign identifiers/keys/presigned URL in DTO, active stored owner, authorization again
before storage and negative scenarios. Other stories do not add a new authentication/security
surface; bonus0 is not a penalty. Growth acquisition/adoption is outside this UI change, so bonus0.

## Criterion scenarios

| Criterion | Scenario |
|-----------|----------|
| AC-diary-dark-theme-1 | SC-DD-1 Owned day photo metadata |
| AC-diary-dark-theme-2 | SC-DD-2 Owner isolation and unavailable owner |
| AC-diary-dark-theme-3 | SC-DD-3 Latest selected Moscow date wins |
| AC-diary-dark-theme-4 | SC-DD-4 Approved visual hierarchy uses real values |
| AC-diary-dark-theme-5 | SC-DD-5 Available photo preview |
| AC-diary-dark-theme-6 | SC-DD-6 Missing or revoked photo fallback |
| AC-diary-dark-theme-7 | SC-DD-7 One keyboard and touch action per meal |
| AC-diary-dark-theme-8 | SC-DD-8 Explicit loading error empty and consent states |

## Security BDD variants generated during VALIDATE

These make the already required auth-bypass/injection/cross-owner checks explicit. They refine
SC-DD-2/4/6 and `04_refinement.md` Security Hardening, without changing the frozen AC set.

```gherkin
Scenario: SC-DD-2-A Authentication bypass is refused before photo storage
  Given no session cookie or an unrecognized cookie
  When GET diary or GET an otherwise valid scan photo path is requested
  Then the endpoint returns the existing401 unauthenticated response
  And the photo storage adapter is not called

Scenario: SC-DD-2-B Cross-owner and inactive stored owner do not yield image bytes
  Given two unrelated anonymous sessions and two active accounts have separate meals
  And another recognition retains an inactive account owner
  When a caller guesses a foreign scan photo path or requests its own day
  Then foreign entries are absent from its day
  And foreign or inactive-owner photo access returns the same404 as a missing scan
  And refused photo GET does not call storage

Scenario: SC-DD-2-C Date injection is data rather than SQL
  Given an authenticated session and unchanged saved day rows
  When date contains a SQL payload such as 2026-12-09' OR '1'='1
  Then the date validation returns422
  And no data is modified or foreign day returned

Scenario: SC-DD-4-A An ingredient label cannot execute markup
  Given an owned meal label contains <img src=x onerror=alert(1)>
  When the browser renders the diary row
  Then the label is escaped text and creates no injected img or executable handler
  And the meal remains one navigable result link

Scenario: SC-DD-6-A Forged preview addresses do not send credentials or data elsewhere
  Given photo_url is an external URL or a path for a different recognition id
  When that diary row is rendered
  Then the row uses the neutral fallback
  And no request is sent to that preview address
```

A brute-force/auth-rate-limit BDD case is not newly required: this change introduces no auth
endpoint and preserves existing edge limiting. This does not certify the old rate limiter.
Use real isolated PostgreSQL for owner/date contracts and actual browser checks for escaped labels,
URL refusal, failed image and latest-response ordering; mocks cannot prove tenant isolation.

## Independent dz challenge assessment

Used the actual dz-generated brief `dz-challenge-brief.txt` as questions C1–C8. The brief is
not a review result. This assessment is by a fresh Codex reviewer, not the plan author. The brief's
suggested cross-family Claude panel was unavailable and was not claimed or externally invoked.

One scoped finding, C3/P2, is resolved by the explicit BDD variants in this report: the plan mentioned
auth bypass/input escaping but its eight top-level scenarios did not spell out those attack inputs.
No P0/P1 remains in the revised validation package.

- C1/C6: existing same-origin scan photo route and response/session conventions are reused;
  no new public media boundary, direct browser S3 access or third-party UI dependency.
- C2: late storage purge is a known race with per-image fallback; read snapshot stays consistent;
  additive optional DTO and explicit image/config rollback are planned, not claimed executed.
- C3: real PostgreSQL, bounded query counts/no storage calls, browser date race and negative owner
  mutation can fail on the stated defects. Completion placeholders are explicitly pending evidence.
- C4/C7: scope excludes a new calendar, date markers, pricing/payment/auth rewrite, DB migrations
  and custom photo viewer; the existing result route handles detail navigation.
- C5: inherited30-day retention/consent and ownership are preserved; no silent new product policy.
- C8: ownership units, DTO/path/state contract, known endpoint/files, real-data semantics, widths,
  engines, accessibility thresholds and release gates are named. Runtime SQL details are bounded
  implementation decisions validated against the existing protected-photo policy.

## Implementation handoff and limitations

1. Metadata availability must preserve entries through LEFT JOIN and match actual current scan
   ownership, including inactive stored owners, without equating a URL with authorization.
2. API tests must count real DB calls across differing entry counts for the N+1 claim; a storage spy
   alone proves no storage I/O, not absence of SQL N+1. Keep day read in one snapshot.
3. Do not copy dim mockup text unquestioned: measure effective computed contrast, including alpha
   backgrounds, against NFR2 thresholds. Check link targets, focus and44px geometry in both engines.
4. Local image success/failure uses synthetic fixtures; production smoke with actual CSP and resource
   loading is separate. WebKit emulation does not establish physical iPhone behavior.
5. The feature-scoped report is READY. It does not repair or bless unrelated historical project
   validation reports, prove all global p-replicator checks passed, or establish production readiness.
