# Independent PWA runtime review — corrected-source R7 follow-up
Reviewer family: codex
Spec revision: sha256:ebb2521d3b1ebb95b5f7207cdb6122dbbe8d843d30f35afb076c2996cfbf9579

Date: 2026-12-09. Reviewed integrated runtime: `6ff6045c056ee1c8a484d45171b612a44ea244f2`.
Independent checkout revision before this report: `eb42be4c6953a9717eda4ea29573d36e32b2da28`;
its runtime tree matches that root revision exactly. Its only additional source-tree file is the
independent tests-only commit `786e7b8`. Fix source20be4c76 and financial interoperability correction
cdea0ce were consumed by the coordinator before this review. This reviewer authored no runtime fix.
All agents are Codex family; no different-model review or physical device evidence is implied.

## Verdict

**ACCEPTED for the initial disabled runtime release. No open reproduced blocker in the reviewed scope.**
All ten rows below concern code/local-fixture acceptance. Real OS permission, actual vendor push
subscription/delivery and physical iPhone observation remain unverified A1 work. Delivery must remain
disabled until the separate controlled-device/configuration procedure is satisfied. Installation,
public offline assets and settings can ship independently. The coordinator still owns the separate
payment review, immutable-image checks, protected backup/migration rollout and public smoke; this
report neither performs deployment nor accepts real payments or mail.

The original independent NEEDS WORK judgment has been preserved byte-for-byte as
[review-initial-b1872dd.md](review-initial-b1872dd.md), SHA256
`a8581632b038fd92fc112e34a327fe749ac253d152e8e8c51dd5de47b52b3f80`.
It remains true for its frozen b1872dd source. This new report judges the corrected integrated
candidate and is canonical for the current review-contract tool; it does not relabel the old result.

## Findings resolved by actual corrected-source evidence

### R7-PWA-01 — former P1: stale browser installation across shorter session-cookie replacement

The reviewer independently reproduced all three original failures on8b6992f before applying the
accepted fix: four admissions, perpetual foreign bootstrap404, and fresh former-A quota payloads
[3,3] after B login. These are retained in `original-three-red.log`, exit1, not treated as passes.
The unchanged three probes now pass on the corrected candidate.

The opaque cookie is now revocation-only proof. The actual cookie hash resolves its old session,
current account and retained installation-account snapshots before any row locks. Global budget
comes first, then UUID-sorted account/session NO KEY UPDATE locks. Successful device creation/reuse,
email login, Telegram challenge/finish, pending registration, registration proof, existing email
proof and consent propagate that proof and clear an obsolete cookie only after commit. Invalid
password/signature/replay/token/consent and a late SQL exception preserve state and emit no reset
cookie. An old proof retires exactly its installation, without inheriting preferences/endpoint or
revoking a current B sibling. This is exercised by the19 additional API/PG correction cases and
real cross-account FK barriers, not inferred from signatures alone.

New independent `tests/concurrency/pwa-foreign-proof-admission-review.test.ts` forces BOTH orders
between the actual missing-session B email-login route and admission of an already leased A event.
A real PostgreSQL wait is observed through pg_blocking_pids. Identity-first returns no admission;
admission-first retains only its already-authorized Free3 snapshot, then the B login revokes the
old binding and stale completion is refused. The original A session's ownership stays unchanged;
no remaining old claim can be admitted. Both new cases were independently RED on8b6992f and GREEN
after the fix. Removing only exact-proof retirement again makes both cases RED; exact source-byte
restoration and all five original/new review probes return GREEN. This is a behavioral guard check,
not a source-string assertion or a renamed expected failure.

### R7-PWA-02 — former P2: multiple active bindings and replacement frequency bypass

Opt-in serializes same-session installations, revokes/fences older active bindings and queued work
before activating a replacement. Migration023 enforces one active installation per device_session
with a partial UNIQUE index. The correction tests cover simultaneous activation, direct SQL refusal,
lost-cookie replacement, two previously admitted events, cross-date20hour cooldown and independent
sessions for the same account. Retained same-session dispatch history enforces local-date dedup,
category cooldown and daily first-admission caps across replacement rows. Retries retain their
original admission/day; separate legitimate sessions/browser containers stay independent.
No fingerprint, cross-device tracking, endpoint adoption or budget reset was added.

The index fails closed if unexpected active duplicates exist. The rollout must include023 and
verify the deployment journal, rather than silently deleting a winner/history. No production PWA
subscription is created or migrated by this review. Sender admission and all proof revocation stay
under the same existing lock gate, preserving the monetary notification FK KEY SHARE path.

## Spec conformance

| Criterion | Verdict | Evidence |
|---|---|---|
| AC-pwa-reminders-runtime-1 | met | tests/unit/pwa-public-shell.test.ts executes observed standalone/iPhone/iPad/Telegram and prompt guidance; fresh built Next HTTPS4profiles checks public worker, touch icon and anonymous settings. Physical iPhone crop/install observation remains A1. |
| AC-pwa-reminders-runtime-2 | met | tests/unit/pwa-reminder-ui.test.ts — native permission starts in the direct call before subscription or a network await; default-off/denied/unsupported/disabled/unknown outcomes and explicit choice controls pass. Fresh built Next profiles make0permission calls on load/open. |
| AC-pwa-reminders-runtime-3 | met | tests/integration/pwa-dispatch.test.ts — readonly canonical budget snapshots honor opt-in, exact known zero, partial history and missing refs without allocation; real-PG/TLS lifecycle and formatter/preview tests pass. No sender allocation/debit/diary read or invented quota. |
| AC-pwa-reminders-runtime-4 | met | The original3probes plus new foreign-proof admission barriers are RED before and GREEN after correction; all19 actual caller/recovery/rollback cases, foreign-proof FK2 and actual monetary link/erase FK4 pass. Identity-first0admission, admission-first bounded old snapshot and fenced late completion; current B sibling preserved. |
| AC-pwa-reminders-runtime-5 | met | tests/integration/pwa-dispatch.test.ts actual two-worker/DST/quiet/pause/edit/cap/retry controls plus correction cases for concurrent same-session opt-in, raw SQL UNIQUE, replacement after2admissions and cross-date category cooldown pass; different legitimate sessions remain independent. |
| AC-pwa-reminders-runtime-6 | met | tests/integration/pwa-push-transport.test.ts and pwa-sender-lifecycle.test.ts exercise actual encrypted local TLS, pinned hostname/DNS,10s total DNS/body deadline,8KiB response and bounded concurrency/retries; ambiguous outcomes do not resend,403 revokes only matching installation generation, disabled emits0requests. Accepted is distinct from delivered. |
| AC-pwa-reminders-runtime-7 | met | Generated-worker execution and tests/unit/pwa-reminder-ui.test.ts validate closed/expired/duplicate-key payload rejection, fixed navigate-before-focus target and fresh auth-before-current with stale UI invalidation. The reminder URL is never authorization or current quota evidence. |
| AC-pwa-reminders-runtime-8 | met | tests/unit/pwa-public-shell.test.ts executes deny-before-cache read/write for private/query/RSC/nonGET/cross-origin requests; fresh built Next HTTPS checks exact6public cache assets and CSP/worker headers. Worker source SHA905a1136 is unchanged by the identity fix; no private navigation/API/photo cache is introduced. |
| AC-pwa-reminders-runtime-9 | met | Actual pwa-state-api.test.ts plus correction rollback/foreign proof cases and real TLS/DNS guards pass; unknown provider policy, private/mixed/mapped DNS, redirects, malformed bodies, replay and foreign ownership refuse. Only real canonical HttpOnly proof can retire a binding; no body UUID grants authority. |
| AC-pwa-reminders-runtime-10 | met | Actual PG cleanup/erase tests plus pwa-kill-worker.test.ts pass. Fresh independent built Next retirement at the SAME sw.js URL waits for activation and MessageChannel acknowledgement in2Chromiumprofiles, preserves current document/unrelated cache and remains retired after ordinary reload. WebKit320/375 are normal controls; disabled/focus/labels/no-overflow fallbacks are checked, physical device delivery remains unverified. |

## Checks actually executed

Own isolated PostgreSQL16 fixture: n4-test-pwa-runtime-followup-20261209, loopback32788,
guarded database n4_test. Own ordinary npm ci --ignore-scripts completed0. No production state,
merchant credentials, real endpoint or live provider was used. Node22 was selected explicitly.

| Check | Actual result / private r7-followup artifact |
|---|---|
| Original independent probes before fix |3FAILED, exit1; original-three-red.log. |
| New independent observed-lock barriers before fix |2FAILED, exit1; foreign-proof-barriers-original-red.log. |
| Original3 plus new2 after accepted fix |5passed, exit0; five-review-probes-green.log. |
|19-file actual PG/TLS/auth/financial-FK regression |168passed, exit0; postgres-regression.log. Includes the preceding5, all19correction cases, retention/dispatch/TLS and proof/replay/concurrency; counts are not added as unique tests. |
| Full default unit suite |109files,1026passed and2existing FDC-dump skips, exit0; unit.log. Skips are not passes. |
| Own ordered npm run build |Generated-worker check and all five shared/DB/API/recognizer/web builds actually completed0; build.log. |
| Full npm run typecheck and npm run lint |Both exit0; typecheck.log and lint.log. |
| Fresh own built Next HTTPS normal shell |Chromium375/1280, WebKit320/375:4profiles,0errors/permission calls/external requests/overflow, exact6public assets; browser-normal/results.json. The320px screenshot was visually inspected. |
| Fresh own built Next same-URL retirement |2Chromiumprofiles exercise kill activation/ack/reload and preservation;2WebKitprofiles are normal controls, no false WebKit retirement claim; browser-retirement/rollback-results.json and rollback-served.json. |
| Exact-proof retirement mutation |Behavioral RED on the two new barriers, restored5probes GREEN and source SHA equal; retirement-mutation.json and red/restored logs. No mutated runtime source is committed. |
| Current scoped pipeline/report contracts |Official immutable p-replicator1.13.2 four gates, current canonical review contract, OpenSpec strict noninteractive and DZ static checks recorded in checks.json with exact argv/exit/log/input hashes. These validate metadata/layout, not physical delivery. |

## Final test-fixture correction

After the preceding checks, the coordinator supplied test/doc-only63230fb. Its synthetic P-256
helper now left-pads an OpenSSL private scalar to the canonical32bytes; production key validation
is unchanged. This reviewer inspected/adopted that patch and reran the original3probes, new2actual
admission barriers and2foreign-proof FK cases:7passed, exit0, canonical-fixture-final.log. The
broader168PG/1026unit/build/type/lint/browser results above preceded this fixture-only adjustment
and remain evidence for the same unchanged product runtime; they are not falsely described as a
new full-suite execution. The partner test adjustment and rollout notes belong to the separate
coordinator/financial scope.

One preceding fixture replay was NOT executed correctly: a cherry-pick modify/delete conflict on
the coordinator's newer operations note prevented the chained test environment load, and the next
shell line ran with host Node18/no DATABASE_URL. It failed before meaningful tests, was retained as
canonical-fixture-unconfigured-attempt.log and is excluded from all passing counts. The conflict was
resolved by retaining the exact coordinator note, then the explicit protected test environment and
Node22 were loaded for the successful7case run. No product behavior or strict key guard was relaxed.

## Reviewed boundaries and residual limits

Read current specification, validation, SPARC algorithms/architecture/refinement/completion,
initial negative report, operation/rollback runbook, caller correction and original source contracts;
reviewed actual API/DB auth/session/proof/identity/push/dispatch/cleanup changes, client request and
native-gesture handling, public worker/generation/kill and bootstrap shutdown/configuration.
The new test's proxy only pauses actual PostgreSQL query completion; it does not fake SQL results,
replace identity authorization or manufacture a lock wait. Native HTTP/TLS sender tests use the
explicit guarded local transport constructor; they never make vendor requests.

Fresh local browser checks use the actual built Next frontend and generated workers, loopback
HTTPS and synthetic API capability responses. They are not represented as a live-provider or full
real-user sign-in E2E; actual API/identity/financial behavior is separately exercised on real PG.
Self-signed trust exceptions exist only in those local browser profiles. Physical S3 deletion was
not run; injected erasure/PG ordering tests do not establish removal from Cloud.ru storage.

No new blocker/high finding was reproduced after the correction; the review does not manufacture
findings to satisfy a quota. It establishes local code readiness with sender disabled, not enabled
OS delivery, verified Resend sender, real merchant identity/fiscal registration, charge/refund/payout,
production migration or actual deployed-device smoke. Preserve financial history and compatible
022 writers during rollout/rollback; deployment acceptance remains the coordinator's separate gate.
