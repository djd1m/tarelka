# Independent final email-verification review
Reviewer family: codex
Spec revision: sha256:1237bd8496215f9a86a7615840111cde45d14d6d932d0020c5615de3ecef91ad

Date: 2026-12-09. Reviewer: dedicated final-review agent, separate from frontend/backend authors.
Frozen final complete source: `9aa2e99cd91ba4a7710168b8b2bde28aa4651e9f`; initial frontend seal
`dbda23f5f6eb9b51dac61cf53b3066a25557d7e0`, replayed on integrated backend/settings/calendar/partner
base `312544ab51e0e1e3fdac15e4f09ca706efb466ca` plus reviewer API probes; correction
`009051d752ee21666a36e7ea85e60bb3e4419e60` closes EV-FR-1. Final apps/packages bytes match
coordinator main009051d exactly (git diff empty). Initial review source was db74a0e. Reviewer browser tests
are committed separately, ending at `b3c3e7d9e5803ffbb484ecbadd6ae2fc74686a50`; these add no production code.
Inputs included the frozen specification, independent validation, architecture/refinement/completion,
prior backend findings and correction report, and actual complete source. No mutable author worktree
was reviewed. Both author and reviewer use the codex family: this is independent execution and
review by another agent, **not cross-family review**.

## Verdict

**READY for integration with production sending explicitly disabled.** EV-FR-1 was reproduced
and held acceptance, then corrected and independently replayed. No open blocker/high finding remains. Mandatory registration survives both UI entry points and the API: accepted202 is
pending, account count remains zero, and only explicit authorized proof201 creates a verified account.
Existing email/Telegram login and anonymous use remain available. This verdict does not authorize or
claim live sending, mailbox receipt, deployment, or physical-iPhone acceptance.

## Spec conformance

| Criterion | Verdict | Evidence |
|---|---|---|
| AC-email-verification-1 | met | Actual settings202/account0 and explicit201/account1 in Chromium and WebKit; invitation202 cannot enroll; pending login and replacement refusal on real PostgreSQL. Disabled route/state and unavailable-before-password checks passed. |
| AC-email-verification-2 | met | Same-cookie proof succeeds once; foreign anonymous cookie requires latest registration password and links only consumer. Existing-account token is confirmed after ordinary inline sameaccount login. Wrong-purpose tokens remain unconsumed after refusal. |
| AC-email-verification-3 | met | Real PostgreSQL 20-way pending/existing consume, replay, expiry, resend/consume and revocation races passed. Reviewer replacement probe rejects old token/password and accepts latest proof only. |
| AC-email-verification-4 | met | Independent provider35-unit suite and post-send persistence-failure PG cases pass; failed/unknown remain503 with usable received proof and no account. Actual browser unknown/failed notices retain honest recovery without accepted-delivery wording. |
| AC-email-verification-5 | met | Actual Fastify encoded-route Origin/content-type/body-limit/early429 privacy and two-pool admission/capacity tests pass; foreign authenticated context cannot consume or overwrite another registration. |
| AC-email-verification-6 | met | Actual HTTPS SSR first executable script is native synchronous nonce bootstrap before Next scripts. Both fixed paths and encoded aliases strip fragment before fetch, ignore query token, retain no browser storage/SW/Telegram activity, and expose fixed internal continuation only. |
| AC-email-verification-7 | met | Legacy NULL verification remains false until proof; password login is retained. Foreign completion preserves spent Free and leaves original issuing PWA anonymous until ordinary login; no implicit Telegram/email identity inference. |
| AC-email-verification-8 | met | Independent Chromium/WebKit real same/foreign-cookie proof, inline legacy login, original PWA focus refresh, reload loss/recovery, actual expired proof, and unavailable/unknown states pass. Physical iPhone remains explicitly unverified; WebKit is browser emulation only. |
| AC-email-verification-9 | met | PG logout/rebind/erase/relogin revocation passes. Both browsers now recover after real accepted erasure and settings reload; fresh inactive-binding flag exposes checked logout, anonymous use resumes and account remains erasing. Real PG preserves the same lifetime budget and used7. EV-FR-1 is closed by independently replayed correction. Held DELETE actor changes, including indistinguishable TG-null flags, never label the next actor. |
| AC-email-verification-10 | met | Config/adapter tests, actual page/API no-store/no-referrer, nonce CSP and earliest bootstrap pass. Raw captured proof/password markers absent from reviewer execution logs and36 static browser assets; browser storage empty of proof markers. Mail credentials remain API-only; synthetic compose env wiring passes. |

## Independent execution

All commands ran in the isolated reviewer worktree against its frozen source. API/browser mutations
used disposable `n4_test`, loopback port32778, and injected reserved-domain synthetic mail capture.
No production database, real recipient, DNS, payment, notification, or public deployment was used.
Private reviewer artifacts: `/var/lib/tarelka/four-features-20261209/email-final-review/`.

- `npm test`: **946 passed, 2 skipped**,100 files, exit0. Skips are retained as skips.
- `npm run test:integration -- tests/integration/email-final-review.test.ts tests/integration/email-backend-review-adversarial.test.ts tests/integration/email-verification.test.ts tests/integration/auth-email.test.ts`: **50/50**,4 files, exit0, real PostgreSQL.
- `npm run lint`, `npm run typecheck`: exit0. Shared/db/web/api/recognizer workspace builds: exit0;
  web output includes exactly the two dynamic Pages proof routes alongside the existing App Router.
- Reviewer-owned `tests/browser/email-final-review.mjs`: **16/16 groups**, actual production Next HTTPS,
  Chromium/WebKit320/375, emitted HTML/CSP/order, alias redirect/fragment, query rejection, storage,
 44px targets, held503 logout retention, held privacy mutations including opaque TG actors, and
  real browser me503/offline-proof/retry/invalid-link recovery with intercepted failure responses.
  Settings/invitation/proof each reject logout200 when fresh me still requires session reset, then
  permit recovery only after a fresh unflagged guest response (both engines).
- Reviewer-owned `tests/browser/email-final-real-flow.mjs`: **8/8 groups**, actual API/PG, four flows
  in each engine: settings pending→explicit proof, foreign-password/current-only link, legacy inline
  login plus original PWA focus refresh, accepted-erasure→reload→checked anonymous continuation (original red regression replayed green).
- Initial sealed author's `tests/browser/email-verification.mjs` independently rerun before correction: **11/11 groups**,0 page
  errors, exit0. A private regular copy changes only fixture directory/capture filename/assigned DBport;
  source assertions are unchanged. This is the reviewer's execution of the author's test, not copied
  author evidence. It additionally covers invitation pending/enrollment, wrong-password/503 login and
  failed logout notices, failed/unknown delivery, expiry, reload loss/recovery, opaque-TG privacy
  callbacks and already-accepted erasure invalidation. Author sealed artifacts were not overwritten.
- `scripts/check-env-wiring.sh`: exit0 using actual read-only compose expansion with explicitly
  synthetic required placeholders; API/recognizer/web variables present. This does not inspect or
  attest production configuration.

Initial local verification failures were fixture issues, not hidden passes: the reviewer's new test
helper needed a narrower TypeScript payload type; a shared node_modules workspace symlink resolved
stale main dist until replaced by isolated local workspace links and rebuilt packages; custom Next
runtime needed NODE_ENV=production; the legacy-send fixture correctly hit the60s cooldown until only
its synthetic admission timestamp was aged61s. Corrected executions above passed without production
source changes. A supplemental Next development StrictMode experiment was blocked by the unchanged
CSP prohibition of unsafe-eval and unexpectedly replaced reviewer build assets; both owned servers
were stopped, the production build restored, and the production browser probe rerun. Development
effect replay was not established and is not claimed. Source audit confirms token ownership survives
effect setup/cleanup replay and effects never consume proof; production double-submit and refresh
deduplication were exercised. Browser redirect expectations distinguish native engine behavior below.

## EV-FR-1 — P2, closed: reload lost post-erasure anonymous recovery

On frozen `db74a0e`, real register202→explicit proof201→settings accepted DELETE shows
“Продолжить без аккаунта”. Reload settings before pressing it: `/auth/me` returns200 guest, local
`erasing` is reset, and the only visible account control is “Войти”; no checked logout is reachable.
`POST /auth/device` reuses the same linked session; `POST /scans {}` returns409 `account_erasing`.
A direct explicit `POST /auth/logout` returns200 and the same malformed scan then advances to422
`idempotency_key_required`, proving the erasure account binding blocked anonymous use.

Private actual execution: `post-erase-reload-probe.log`. The extended reviewer browser scenario is
“reload after erasure retains checked anonymous recovery without canceling server erasure”.
Keep a checked logout/recovery route reachable after reload/unknown account state without claiming
an erased actor is the current actor or canceling server erasure. No implementation fix was made
by this reviewer. The coordinator correction009051d adds only an authoritative optional boolean
`session_reset_required` for an inactive bound guest, with no identity/status/PII; three UI entry
points expose explicit checked recovery. Logout200 is insufficient unless fresh me is an unflagged
guest. Independent real reload regression now passes in both engines; PG proves erasing status and
same budget/used7 persist, and scan409 becomes ordinary422 validation. Three-surface negative
acknowledgment probes also pass. The original red log remains preserved; acceptance hold is lifted.

## Security and race audit

The API consumes proof and creates/links/deletes pending in one transaction after snapshot and both
session checks; KDF and mail transport remain outside transactions. Same-cookie and foreign-password
branches share the locked validation. Existing verification does not call identity/budget linkage.
The reviewer independently added wrong-purpose, replacement-context/password, and foreign-account
probes instead of relying exclusively on previously accepted tests. Prior EV-BR-1/2/3 are closed by
the accepted backend correction; their original report remains historical evidence, not open findings.

Actual emitted HTML confirms `_document` precedes framework execution; Pages `_app` includes no
AppRoot Telegram SDK/autologin. Native fragment bootstrap preserves ordinary search parameters but
never extracts a query token; continuation links remain fixed `/settings`. Raw encoded HTTP requests
produce same-origin fixed307. Chromium navigation demonstrates native redirect fragment inheritance.
WebKit normalizes unreserved percent encodings before sending and can return200 while retaining an
encoded address-bar path; its decoded path is still the fixed proof route, with token stripped before
asynchronous work. Neither behavior redirects externally or bypasses the proof screen/bootstrap.

Privacy callbacks use an unconditional auth-signal generation, independent of email/roles, so two
Telegram actors with identical visible flags are covered. The shared pending lock blocks auth during
a sent DELETE and releases after settlement. Accepted erasure remains server-side while checked
logout restores guest use. Ordinary failed-logout feedback survives a fresh same-actor read and clears
on observed actor change. The shared invitation form's separate pending outcome and retained failure
messages were also executed against the real Next runtime.

Deeper adversarial review after the initial clean audit included the three new PG probes, actual
HTML/CSP ordering, two native browser engines, held network responses and indistinguishable TG
actors. Apart from EV-FR-1, no additional code defect was established; a finding quota is not a reason to invent defects.
This evidence bounds the verdict and does not prove absence of all future races or browser defects.

## Gates and limits

The immutable official p-replicator1.13.2 checker and installed role-map sources are used. A regular
feature-only copy is byte-hash checked; `final-review-report.md` is copied byte-for-byte to its
canonical `review-report.md` slot for contract checking. Traceability, completion, report revision,
criterion scenarios and review-contract all PASS (exit0); results are recorded in the terminal
reviewer receipt. The10AC review-contract has exactly10 verdict rows.
Completion retains exactly3 columns and actual regular relative files/literal test titles for all10AC.

The full-tree checker retains unrelated legacy report/completion debt and exit2; it is not waived or
relabelled green by the feature-scoped pass. The independent final review changes no implementation.
Owner sending domain/From/key/DNS are not configured: production must remain N4_MAIL_MODE=disabled.
Actual deliverability, receipt in a real mailbox, physical iPhone Mail/Safari/installed-PWA behavior,
and production performance/global-lock contention remain unverified. Activation and physical-device
proof require their own later evidence; disabled/test code does not imply them.
