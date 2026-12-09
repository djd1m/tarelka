# Identity lock preparation — partial R3 evidence

This prepares actual callers for the later PWA revocation hook. It does not
implement that hook, close AC4/10, or claim a deployed PWA. Source preceding this
unit063b02e includes accepted payment schema/domain93a74a0; runtime remains the
previous published release. Migration022 must not be deployed with old monetary
writers; the known conflict-target/application integration remains outstanding.

The new DB helper resolves current/target existing accounts under the caller's
already-held budget gate, locks accounts then sessions in UUID order, and uses
NO KEY UPDATE for these non-key transitions. Email login/logout/existing proof,
Telegram login/challenge and erase/withdraw callers now establish that order.
New confirmed registration preserves the explicit exception: pending proof and
both anonymous sessions are locked before inserting a new verified account.
Its session order is now UUID rather than token-hash order. Password KDF and
photo purge stay outside the transaction; proof/replay refusal still rolls back.
Account deletion also rechecks the presented session after waiting for the gate,
so a stale pre-transaction account hint cannot delete a former account.

Root exported accepted payment ports and appended exactly the three approved022
relations to the closed migration inventory; no old migration was rewritten.

Actual Node22 results on isolated PostgreSQL n4_test:

- Final12-file regression run:96 tests passed, including13 payment-domain cases,
  migration inventory, email proof, Telegram replay/challenge, consent races and
  two new cross-account identity/notification-FK barriers. DB/API/recognizer
  builds, root typecheck and scoped lint passed.
- The new barriers execute the actual shared identity link and real notification
  FK while forcing opposite lock orders. They prove compatibility of the new
  lock primitive with that FK; full new sender/PWA-revocation/payment-writer
  barriers remain integration acceptance work.
- Replacing only the helper's account lock with FOR UPDATE makes the money-first
  barrier fail with an actual PostgreSQL lock failure; restoring source passes
  both cases. Before/after SHA256 matched. Initial synthetic account fixtures
  violated identity/password constraints and were corrected; these were fixture
  failures, not counted as positive evidence.
- Existing browser-challenge test paused on the old SQL lock spelling; its probe
  now recognizes both lock modes and still observes real PostgreSQL contention.
  It passes with unchanged expected nonce/result behavior.
- An earlier run including physical-object erasure could not run that suite:
  localhost19999 had no object store. Attempts to pull the repository-pinned
  official MinIO image from Docker Hub and Quay failed. No object-store pass is
  claimed; no production bucket/config was used or changed.

Private reproducible logs and mutation JSON are under
`/var/lib/tarelka/four-features-20261209/pwa-runtime/identity-preparation-*`
and `identity-lock-mutation*`. No live mail, payment, notification or deployment
was performed by this preparation. After021 integration the hook must include
retained installation snapshot participants, revoke before actor/status mutation,
and prove actual state/transport races independently.
