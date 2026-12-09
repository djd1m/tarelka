# Independent PWA runtime code/security review — initial R7
Reviewer family: codex
Spec revision: sha256:ebb2521d3b1ebb95b5f7207cdb6122dbbe8d843d30f35afb076c2996cfbf9579

Reviewed product revision: b1872ddfb08a8578aa81164587dc5c4e0d9f8188.
Independent adversarial tests:5035697c7f69d46d8912165aec2448d1f3a52f9f, changing tests only.
Date:2026-12-09. Reviewer authored earlier requirements validation, no runtime implementation.
All agents are Codex family; no diverse-model panel or stronger independence is claimed.
Isolated checkout/database; root's ongoing fixes/payment P3/P4 are excluded from this judgment.

## Verdict

**NEEDS WORK — P1 shared-device lifecycle blocker and P2 duplicate-active-binding blocker.**
Three new real PostgreSQL/API assertions fail on the frozen candidate. Existing passing suites do
not cover these paths. No merge/deployment acceptance from this report. Root acknowledged both
findings and is preparing fixes; a fresh independent follow-up must judge the corrected source.

## Findings

### R7-PWA-01 — P1 / blocker: shorter session-cookie replacement leaves the old browser binding live

Sources: apps/api/src/routes/auth-device.ts:19–29; packages/db/src/pwa/repository.ts:98–104
and installation():33–35; apps/api/src/auth/link-session-to-account.ts:22–24;
apps/web/app/pwa/reminder-request.ts:106–113. The session cookie expires after7days while the
install cookie lasts90days. Creating a replacement device session does not examine/revoke the
surviving install proof. Bootstrap finds that install token but insists on its old device_session,
so the actual frontend recovery roundtrip returns404 repeatedly. A subsequent actual email login
B changes only the replacement session; the retained installation still refers to old session A.

Reproducer in tests/integration/pwa-runtime-review-adversarial.test.ts:

1. Account A opts in with an actual sealed subscription and used7 canonical Free budget.
2. Omit only the expired n4_session cookie, retaining n4_pwa_install; call actual auth/device.
3. Current returns404, and actual POST installations/current with the new session/install proof
   also returns404, whereas a safe fresh recovery must be possible without manual HttpOnly edits.
4. In a separate case, perform actual HTTP login as B using the replacement session and surviving
   install cookie. The login succeeds and the current session is confirmed bound to B.
5. Make the old A schedules due only AFTER that login. Dispatcher admits two fresh payloads with
   free_remaining3. Expected no fresh former-A admissions; received[3,3].

This is not an allowed15minute residual admitted before a revocation. These are NEW admissions
under A after B has taken over the same surviving browser-container proof. No physical OS display
or vendor call was performed; actual sender authority and A quota payload were reproduced in DB.
The already-encrypted endpoint remains usable by the background sender, which cannot consult B's
current browser cookie itself. The lifecycle seam must revoke it before establishing the new actor.

Required fix: carry the server-proven opaque install token through session creation and all identity
establishment seams, resolve/lock its actual participants first, and revoke only that proven old
binding under the existing transaction order. Clear/rotate a foreign surviving install cookie so
bootstrap can create an unbound current-actor installation. Do not return old preferences or transfer
old endpoint/consent to B; do not broaden revocation to unproved UUIDs or unrelated devices. Preserve
invalid email/Telegram/challenge proof rollback and quotas. Exercise all session-creation/login
paths, not just the preferences page. Expected red→green titles are cases2 and3 in the new file.

### R7-PWA-02 — P2 / blocker: replacement bootstrap proofs permit multiple active bindings for one session

Sources: packages/db/src/pwa/repository.ts:106–130; migration021 unique endpoint_digest only;
packages/db/src/pwa/dispatch.ts:admissionCap. Bootstrap caps UNBOUND rows but not active binding
count; opt-in activates one row and never retires another active row for the same device session.
Distinct valid endpoints bypass endpoint uniqueness. Existing daily/cooldown guards are correct
per row, but new active installation rows reset the effective browser-container admission domain.

Actual case1 creates two bootstrap cookies for the SAME device_session, confirms each with a
separate valid synthetic endpoint, and makes lunch+dinner due. It obtains FOUR admissions and two
active bindings. Expected at most one current binding/two daily admissions; received4. This is the
server-visible replacement-proof path, not a claim that independent browser containers/accounts
must share one quota or that a user cannot own multiple devices. The coordinator explicitly
confirmed this as violating FR4's single-current-binding meaning and needing a fix.

Required fix: serialize conflicting current bindings under the real owner/installation locks and
retire the previous binding/queue before a replacement becomes active, with a durable invariant
where appropriate. Preserve endpoint ownership conflict refusal and anonymous use. Retained
revoked state must still support dedup/day/cooldown semantics as specified. Case1 must turn green
and real concurrent opt-ins/bootstrap-loss/replacement/rollback controls must also pass.

## Spec conformance

Verdicts below concern local code acceptance, not A1 physical install/permission/delivery. AC4/5
failures override any aggregate. AC10 remains unverified for final integrated retirement on the
corrected candidate; inspected prior root proof is explicitly not a fresh R7 execution.

| Criterion | Verdict | Evidence |
|---|---|---|
| AC-pwa-reminders-runtime-1 | met | tests/unit/pwa-public-shell.test.ts plus independent pwa-public-shell.mjs8-profile HTTPS component fixture pass; observed context/prompt-only guidance and preserved anonymous use; physical iPhone/icon observation remains A1. |
| AC-pwa-reminders-runtime-2 | met | tests/unit/pwa-reminder-ui.test.ts direct-gesture ordering/default/denied/disabled controls and independent8-profile reminder UI fixture pass; no native permission/provider calls, only instrumented counters. |
| AC-pwa-reminders-runtime-3 | met | tests/integration/pwa-dispatch.test.ts real same-client canonical read-only quota/known0/partial/missing/paid controls pass; shared code-owned formatter/preview tests pass. Container lifecycle failure is separately not met under AC4. |
| AC-pwa-reminders-runtime-4 | not met | New independent cases2/3: surviving install+new session gives perpetual bootstrap404; actual B login still permits new A quota payloads[3,3]. R7-PWA-01. |
| AC-pwa-reminders-runtime-5 | not met | New case1: same-session replacement proofs create two active bindings/four admissions, bypassing one-container effective2/day domain. Existing per-installation DST/cap/cooldown/dedup/retry tests pass but do not cure FR4 multiplicity; R7-PWA-02. |
| AC-pwa-reminders-runtime-6 | met | Independent real PG/TLS sender/transport cases pass: encrypted request, pin/hostname, actual10s body/DNS,8KiB, max4,403 installation isolation/stale generation, bounded429/unknown nonresend; disabled config controls pass. |
| AC-pwa-reminders-runtime-7 | met | Generated-worker tests execute fixed navigate-before-focus/hostile-payload rejection; UI fresh auth-before-current/stale-response controls pass and component browser fixture covers invalidation; no payload used as current identity/budget. |
| AC-pwa-reminders-runtime-8 | met | Public worker generated-artifact check and independent HTTPS/real-CacheStorage fixture pass with exact6public assets, private/query/RSC/navigation deny before cache and neutral offline. Unknown paths remain network-only. |
| AC-pwa-reminders-runtime-9 | met | Independent state API/validation and TLS controls pass for cookie/origin/rate-before-parse/ownership/replay and code-owned host policy/DNS guard; no raw provider body/endpoint keys logged. Lifecycle loss of the shorter session proof is AC4 failure. |
| AC-pwa-reminders-runtime-10 | unverifiable | Independent cleanup/erasure PG cases and kill-worker generation/runtime unit pass; prior root actual retirement/derived-image reports inspected. Fresh built-Next HTTPS/kill lifecycle verification deferred to corrected-candidate follow-up; no whole-release rollback acceptance here. |

## Checks actually executed

Own npm ci --ignore-scripts completed0. Own PostgreSQL16 container
n4-test-pwa-runtime-final-review-20261209, loopback32785, guarded n4_test; no shared fixture/prod
truncation. Only synthetic keys/accounts/endpoints and localhost TLS were used.

| Check | Actual result / artifact under private pwa-runtime directory |
|---|---|
| New independent adversarial integration file |3tests/3FAILED, exit1; r7-adversarial-red.log; expected4≤2 failure, recovery404 failure, new A quota[3,3] failure. |
| Five focused PWA unit files |46passed, exit0; r7-pwa-unit.log. |
| Six existing PWA PG/concurrency/TLS files |64passed, exit0; r7-pwa-integration.log; includes two actual10s DNS/body cases and real identity link/FK barriers. |
| New test scoped ESLint |exit0; actual command executed before5035697 commit. |
| Independent public-shell HTTPS browser runner |8profiles pass, exit0; r7-public-browser/results.json and log; actual worker/cache behavior, not built Next or native permission. |
| Independent reminder UI HTTPS browser runner |8profiles+9scenarios pass, exit0; r7-ui-browser/results.json and log; instrumented native APIs, not real provider or OS delivery. |
| Own ordered npm run build |exit0, r7-build.log; generator then all five actual workspace compilers/Next build. These already running checks completed before the coordinator's stop/follow-up direction. |
| Current scoped document/review contracts |Recorded separately below/private gate outputs; metadata/coverage consistency never overrides not-met verdicts. |

No new source was mutated to create greens. Three red probes are not ignored, skipped or relabeled
as expected behavior. Tests were committed separately in5035697 for coordinator fixes; this
report commit changes documentation only. No further browser/build is started on known-bad source.

## Reviewed boundaries and remaining scope

Actual code read: PWA routes/config/validation/crypto/request builder/transport/sender; DB state,
cleanup/time/dispatch and migration021; common identity participant helper and actual link/email/
Telegram/withdraw/erasure diffs; UI install/request/browser/panel/entry/shared notification protocol;
worker template/generated artifact, update/kill generator, middleware/CSP/headers/server/bootstrap.
Read applicable CLAUDE/toolkit-map/code-reviewer/security/testing instructions, exact spec/validation,
SPARC roles/worker contracts and operation runbook. Earlier independent requirements authorship is
disclosed; no implementation authorship. Read source rather than relying solely on worker receipts.

The inspected sender uses one admission DbClient/global-first/current actor locks, post-lock clock,
readonly canonical refs and paid predicate; it records immutable first admission/day/cooldown,
reclaims only leased jobs, and completes/revokes with fence+generation checks. Real web-push builder
has no external library send/retry; transport exact-host/public-DNS pin/SNI/no redirect/proxy,
response/deadline/capacity guards are exercised. Privacy hooks precede parse errors and general
rates; keys are API-only and initial mode remains disabled. No additional reproduced P1/P2 finding
in those exercised bounds. Full combined monetary P3/P4 application/FK behavior is not in this frozen
base and is a separate release blocker; old refund/renewal writer incompatibilities are not invented
as new PWA findings. Do not deploy migration022 with old money writers.

Kill/in-flight-write hypothesis: normal publicResponse opens its cache before network wait, so a
late put uses the already-open handle, not a fresh named open after retirement. Public-only gating
still forbids private caching. No reproduced resurrection/private-cache flaw is claimed. Root's
acknowledgement/reload rehearsal was inspected; corrected-candidate independent built lifecycle
remains pending along with final source integration, required full lint/type checks and complete
release review. Component fixtures/build are not substituted for that measurement.

Root is fixing the two reported lifecycle failures. Follow-up must use a fresh frozen corrected
revision, reproduce red→green for all3cases, inspect all creation/proof/link seams and invalid-proof
rollback, rerun affected PG/API/UI concurrency plus remaining required gates, and independently
verify any changed cache/retirement behavior. Physical iPhone/native permission/provider delivery,
real email/Telegram/model/merchant/payment and production deploy remain unperformed.
