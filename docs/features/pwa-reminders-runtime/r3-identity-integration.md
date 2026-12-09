# R3 identity revocation integration

This builds on4e92f4c's caller lock preparation and accepted021 state ports.
It closes the identity hook wiring; final sender/money-writer cross-unit races,
R7 acceptance and production release remain pending.

Before its first row lock, the identity helper now resolves retained PWA account
snapshots as well as current session accounts. Erasure includes sessions found
through those snapshots. Existing accounts and sessions are still locked in
UUID order under the global budget gate with NO KEY UPDATE, allowing financial
notification FK KEY SHARE to progress. A new proof-created account remains the
documented exception: lock anonymous issuing/consumer sessions, consume proof,
insert new account, then attach within the same transaction.

The common email/Telegram link revokes PWA only when the actor changes, before
updating session.account_id. Logout revokes before detach. Withdraw/erase revoke
before consent/status/card mutations. Final erasure deletes all matching local
PWA rows before session detach; photo purge stays outside transactions. Erase
also invokes accepted payment epoch/cancel/contact-scrub logic, without a network
call or rewriting financial history.

Root review found one R2 mismatch: account-scoped revoke selected retained
account_id only, although its contract also promised current-session ownership.
The SQL now covers both. It does not broaden revocation to another current B
installation merely because the same device retains a revoked A snapshot.

Actual final Node22/PostgreSQL evidence:

-14-file regression:129 tests pass, including email proof, Telegram replay/
  challenge, migration inventory, state API, payment primitives and consent races.
-6 new lifecycle cases cover proof-before-link, replay preserving a new choice,
  logout preserving budget identity/used7, immediate current-session revoke,
  final A erasure preserving current B, and actual lock-wait stale-account refusal.
-2 existing cross-account FK barriers now also create an active PWA binding and
  verify the actual identity link revokes it atomically in both forced orders.
- Deliberately removing the central hook or the current-session SQL union makes
  the corresponding behavior assertion fail. Restoring exact source bytes passes
  all8 focused lifecycle/FK cases. Prior FOR UPDATE mutation separately proves
  the account-lock guard against the real notification FK.
- DB/API/recognizer builds, root typecheck and scoped lint pass on final source.

Private logs: assigned pwa-runtime/r3-final-regression.log, r3-lifecycle.log,
r3-mutations.json and individual red/restored logs. Physical S3 deletion was not
run; local injected erasure proves DB sequencing only. No live mail, payment,
push, user enrollment, production migration or deployment occurred in this unit.
