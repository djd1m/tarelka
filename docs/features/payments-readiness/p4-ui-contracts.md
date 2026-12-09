# P4 manual purchase and refund review UI

Source baseline `cbd95b1`. Specification SHA256
`6987d7a5bd29af9259b463a28c2126b2024b3d5f2a9f6f381491d62fc2b0aa3d`.
P1/P2 were accepted before this unit. P3 froze its exact wire contracts before
parallel pure UI implementation and independently confirmed the resulting keys.
This is a P4 implementation handoff, not full-feature review, live payments or
an assertion that the old backend in this worktree already implements P3.

## Root integration ports

- Existing `ProScreen` props and both server page files are unchanged. The screen
  fetches fresh account then subscription state, taking authoritative mode and
  current offer price from the latter. An initial status label cannot establish
  paid access. Expired access allows explicit manual checkout; no automatic
  checkout, renewal, saved-card or provider request is made on page opening.
  Existing content-free pro_view analytics remains; its POST is not a payment.
- `payment-request.ts` contains strict canonical checkout/status parsers, fresh
  account checks, bounded owned-intent polling, exact money/contact validation
  and owner review helpers. DB imports are type-only: no database client or
  provider secret is imported into the browser bundle.
- `ReturnScreen` reads one valid intent UUID from the URL. It never uses global
  subscription state as proof of that purchase. Polls are at most 20, 1500 ms apart,
  with abort/account-change invalidation. Paid, canceled, unknown, held, refund
  classification and receipt registration are rendered separately.
- Root mounts `RefundReviewPanel({active?: boolean})` from
  `apps/web/app/pro/refund-review.tsx` in its existing owner pane. Default active
  is true; false renders nothing and does not read the inbox. Frontend role
  checks supplement the backend guard, never substitute for it. No existing
  cabinet/settings/layout/backend file was changed by P4.

## User and operator decisions

Before a checkout POST the user enters and explicitly confirms receipt_email.
Telegram accounts with no login email work. Billing contact is not registration,
verification, recovery or a new login identity. Canonical 201 pending requires a
safe HTTPS redirect; 200 completed requires null redirect and remains on-screen.
Errors never assert no charge or an automatic refund. Fake/test labels appear
before the action and on the result; mode from the fresh API precedes enabling.

Unknown checkout keeps the same idempotency UUID. Per root's explicit scope
clarification, only that random non-authorizing UUID may be in sessionStorage;
no contact, actor, cookie, receipt, admission capability or response is persisted.
After reload the user reenters the same billing contact and confirms it again.
Explicit auth changes and verified paid/canceled results clear the key. Held/
unknown cases retain it. Storage denial falls back to memory, so a reload in
that environment cannot promise recovery; the server's pending-intent guard
still prevents silently opening another concurrent purchase.

Owner review forwards expected_end exactly, including its original microseconds.
The operator chooses preserve/set_end, a cumulative bounded clawback and a closed
evidence reference. The UI never initiates a provider refund or payout. An
unfulfilled partial payment's preserve option explicitly says it will provide
access; an unfulfilled full refund says no new access. Unknown saves retry the
same frozen body/key. 409 requires refreshed evidence and a new explicit decision;
it never silently resubmits old facts. One unresolved operator mutation blocks
competing forms/automatic refresh until its outcome is known or auth invalidates.
Only the matching payment/version can be removed after acknowledgment.

Paper colors, collapsed quota details, normal-case labels, visible focus, 44 px
actions and responsive fields keep the new flows consistent with compact settings.
The current 30-day product retains its existing monthly price wording; a future
different period configuration would require a duration prop/API extension.
No price, rate, term, licence or historical monetary fact was changed here.

## Actual checks and evidence limits

Node 22 with an ordinary isolated npm ci --ignore-scripts; no shared node_modules
mutation. Full final unit run: 1014 passed, 2 existing FDC-dump skips, 106 files,
exit 0. Focused UI/owned-return unit: 17 passed. Static Pro markup: 10 passed using
the integration runner but no PostgreSQL; this is not database proof. Root
typecheck, full lint and all five ordered workspace builds passed.

The actual HTTPS component/HTTP-contract fixture passed 8 Chromium/WebKit profiles
at 320/375/1280 px, including iPhone UA, plus 20 boundary scenarios, 0 page errors and
0 external network. It exercises explicit contact, no page-open checkout POST,
reload/same key, auth invalidation, 200 without redirect, 201 navigation, test mode,
expired access, ownership 404, partial/full/receipt separation, actual 20-poll cap,
stale actor response, exact-microsecond owner requests, 503 same-body retries,
stale 409/new explicit decision, unsafe end refusal and unfulfilled option wording.
Only the poll-cap fixture accelerates 1500 ms timers; unit tests verify the actual
1500 ms argument. 320 px form/owner screenshots were visually inspected.

Three seeded guards each fail behaviorally when removed: provider HTTPS URL
validation, persisted retry UUID recovery, and exact microsecond review evidence.
Restored source passes and SHA256 matches. An early fixture selector was corrected
to the explicit accessible select name. Another browser attempt overlapped a
deliberate mutation and was not counted; final exact-source browser execution
ran sequentially after restoration and passed. Full lint initially found only
fixture global declarations; the declarations were corrected and lint passed.

Private logs/artifacts live under the assigned payments-readiness run directory:
manual-ui-final-unit.log, manual-ui-focused.log, manual-ui-static-pro.log,
manual-ui-build.log, manual-ui-browser-sealed.log, manual-ui-browser/results.json,
and manual-ui-mutations/results.json. The terminal receipt binds the final commit
and actual mechanical pipeline/OpenSpec/DZ outcomes.

No real provider, merchant key, charge, refund, payout, email, production config,
deployment, physical iPhone or end-to-end P3/Next/Caddy integration was used.
Root must integrate P3 and mount the owner panel, then perform independent code/
cross-unit review and its release checks. No feature-level AC or activation gate
is marked complete by this worker.
