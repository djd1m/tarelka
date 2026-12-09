# Independent partner cabinet review

Reviewer family: codex
Reviewer: /root/partner_cabinet_review (independent of PLAN and IMPLEMENT authors)
Reviewed source: `29f7e63276b7f239a3fbc24ee67084a857ce0797` (backend parent `86093fdb20c7a0075c7000ec4fd2b847448fcbb8`).
Spec revision: sha256:0efb4aa823dee9f3171e86395be63834d9f5b1d79bbb2ab9f55131a1dcf340d3
Date: 2026-12-09.
Verdict: CHANGES REQUESTED — one independently reproduced P2 in period selection; no P1 found. This is source/local QA review, not deployment or production acceptance.

## Finding

### P2 — Preserve the selected dashboard period during focus/visibility refresh

Location: `apps/web/app/cabinet/page.tsx:139` (new refresh callback and listeners at 133–149).
The new focus/visibility/storage refresh always calls `loadDashboard('week')`, while `window_` retains the user's day/all selection. After selecting day and returning to this tab, the highlighted day filter therefore labels weekly results. This is an ordinary tab-return path, not a crafted response: the actual API request is `window=week`. Account-change refresh has the same mismatch. It violates AC-partner-cabinet-fixes-5's selected day/week/all behavior and can mislead a partner about referral volume and conversion.

Independent reproduction used real source Fastify API plus test PostgreSQL and the exact production UI at both 1280×900 and 390×844: seed 30 accepted visits, move ten to three days ago; select «день» and observe 20; dispatch actual window blur/focus events, wait for refresh, and observe 30 while «день» remains selected. Captured request reports `window=week`. This also changes the displayed link-conversion denominator from insufficient data to a numeric value under the day label. Fix refresh to use the current selected window (and reject obsolete responses when changing windows); do not introduce a stale selected-window closure.

Evidence: private `review-browser/period-mismatch-{1280,390}.json` and screenshots; reproducible added assertions in `review-partner-cabinet.mjs`. Each JSON records selected=day, dayExpected=20, displayedAfterFocus=30, actualApiWindow=week. The reviewer did not change product code.

## Spec conformance

| Criterion | Verdict | Evidence |
|-----------|---------|----------|
| AC-partner-cabinet-fixes-1 | met | Independently executed actual browser own/blocked links, real clipboard success, injected clipboard denial with full manual selection on desktop/mobile; separate real-API browser no-code explanation and no copy control. PG owned links/empty and APP_ORIGIN rather than Host also pass. |
| AC-partner-cabinet-fixes-2 | met | Independent PG cookie/Bearer/anonymous/nonpartner/foreign query/Host/privacy/no-store checks; active/inactive owner, payout-details, exports and notifications matrix. Actor query and SQL scopes inspected; no payer identity in new response/cursor. |
| AC-partner-cabinet-fixes-3 | met | Independent actual PG ten competing deeplink applications produce exactly one visit; explicit, blocked, invalid/repeated requests produce none. New visit INSERT shares the applied-code transaction; historical events are not updated. |
| AC-partner-cabinet-fixes-4 | met | Independent actual concurrent API enqueue with retry produces one attributed install/marker; rejected attribution yields null; explicit rollback removes reservation. Enqueue invokes marker/event inside quota/recognition transaction; preexisting markers are seeded without rewriting facts. |
| AC-partner-cabinet-fixes-5 | not met | Server threshold/window/event-code preservation PG checks pass, and explanatory UI is visible. Independent actual browser demonstrates weekly 30 visits and numeric conversion under selected day whose real value is 20 and insufficient_data after ordinary focus refresh; finding above. |
| AC-partner-cabinet-fixes-6 | met | Independent PG >200 full-ledger oracle includes old payout/clawback, negative balance, inclusive payout maturity and limit=1. SQL SUM reads full owned ledger in the same REPEATABLE READ transaction as history. Safe-integer unit checks pass; all totals and derived deferred are checked. |
| AC-partner-cabinet-fixes-7 | met | Independent PG walks 205 equal-microsecond timestamps once using limit100; malformed/repeated/oversize/foreign cursor tests pass. Canonical microsecond cursor units pass. Actual desktop/mobile UI loads 205 rows, then discards held A history response after B cookie/focus switch and clears A panels. |
| AC-partner-cabinet-fixes-8 | met | Independent PG first A/late B/new-session/canceled/expired/refund-return scenario keeps A. Account decision is the accrual authority and old ledger rows have no update path in the change. |
| AC-partner-cabinet-fixes-9 | met | Independent PG first none plus late attribution, needs_review, unknown fee and zero net preserve first decision without accrual. firstPaidDecision precedes review and nonpositive-net exits. |
| AC-partner-cabinet-fixes-10 | met | Independent real PG duplicate/concurrent successes, replay before subscription extension, rollback, fake webhook, self, unresolved, INSERT-only application permission, inactive retry and crossed-partner FK tests pass; synthetic pre-migration actual SQL preserves old events/ledger and known/unknown/conflicting locks. Account NO KEY UPDATE order and no money-path global-budget dependency inspected. |

## Independent execution and source binding

Own detached worktree: `/home/tarelka-partner-review`, created from the exact reviewed commit. Specification hash independently recomputed and matches the frozen revision. Read CLAUDE, applicable project security/testing instructions, all five SPARC documents, validation/dispatch and actual source changes; reviewed auth, enqueue, erasure and renewal integration seams. No subagents, deployment, pushes, real provider requests, payouts or external notifications were used.

All executable checks used Node22 from the supplied PATH from dependency installation onward. Only the allowlisted isolated `n4_test` at loopback32774 was used, from the authorized private test-env file; credentials were never printed. External fetch was blocked. Tests used source Fastify/buildServer with synthetic payment/storage adapters, no sender.

Independently executed:

- `node --import <private deny-network.mjs> node_modules/vitest/vitest.mjs run --config vitest.integration.config.ts tests/integration/partner-cabinet-fixes.test.ts tests/integration/partner-cabinet-migration.test.ts`: exit0, **17 tests** (16 acceptance/concurrency +1 migration).
- `node node_modules/vitest/vitest.mjs run tests/unit/partner/earnings-cursor.test.ts`: exit0, **3 tests**, canonical lossless cursor/hostile input/unsafe sums.
- `node --import <private deny-network.mjs> --import tsx tests/browser/review-partner-cabinet.mjs`: exit0 for existing functional assertions plus **confirmed period-mismatch reproduction** on desktop/mobile. Actual referral page produces one accepted deeplink event. A successful script exit does not mean AC5 passes: explicit assertions confirm the defect.
- Separate `review-empty-cabinet.mjs`: exit0, real API/mobile no-code state without copy affordance.

Browser used the author's existing Next production artifact read-only after independently matching SHA256 of **94 web/shared source files** to this checkout and recording BUILD_ID and cabinet server-bundle hash in `review-build-binding.json`. API execution came from this review worktree. Production CSP was retained. Loopback Next child PID was created by each harness, awaited and stopped in finally; browser contexts and DB connections were closed. The temporary artifact link and reviewer harness copies were removed from the checkout after preserving scripts privately. No author worktree was modified.

Private evidence directory: `/var/lib/tarelka/four-features-20261209/partner-cabinet-fixes/`:
`review-pg.log`, `review-unit.log`, `review-browser.log`, `review-empty.log`, `review-build-binding.json`, `review-browser/`, `review-browser-empty/`, and copied reviewer scripts. Screenshots visually inspected include the mobile day/30 mismatch. Browser tests transport actual requests into source Fastify with PG; this is local integration QA, not deployed-network E2E.

## Security and integration assessment

Owned codes and money are resolved from active stored account; new URLs use APP_ORIGIN; cursor scope never grants ownership; all ledger SQL uses parameters. Exact cursor timestamp is separate from lossy display dates. Limit/cursor canonical validation occurs before owned history SQL. No new PII response fields or new external service/secret was found. New active-account admission checks preserve normal active behavior and inactive notifications GET200/empty policy.

New payment decision is account-wide, includes none, is created in the successful payment transaction, and is INSERT-only to the application. Provider verification remains outside transactions before dedup writes. Unique payment is checked before subscription extension; account NO KEY UPDATE serializes writers without the cross-partner notification KEY SHARE cycle. Auth/erasure still conflict appropriately and no global scan-budget lock was added to money. Refund now takes account first; erasure retains existing financial history and decisions alongside the retained account row. Migration019 does not reference referral_visit after ALTER TYPE within the same transaction, and the migration runner commits each file before runtime writers use it. It adds markers/locks without historical accruals or event rewriting. No further concrete P1/P2 was established by this review.

Author's stated full build/type/lint, 73 existing PG regressions and five red/green mutation pairs were examined as author evidence; they were not relabeled as independent runs. In particular the crossed-partner red full-FOR-UPDATE/green NO-KEY-UPDATE evidence is consistent with the independently passing concurrent FK test and inspected lock semantics. No unmeasured production performance SLA is asserted.

## Remaining gate

Correct P2 and independently rerun the selected-period/focus behavior plus affected UI checks against the corrected exact artifact. Root still owns integration and final authorized deployed smoke. No full-ready or production-ready claim is made for this reviewed revision.
