# Independent backend correction follow-up
Reviewer family: codex
Spec revision: sha256:1237bd8496215f9a86a7615840111cde45d14d6d932d0020c5615de3ecef91ad
Reviewer: /root, different from backend/fix author. Date2026-12-09.
Reviewed fix: authorf1e479ef7579f66231faf8a7c86042a842edbcd1, replayed6356c2a on isolated pinned initial review27f0585+bd90d6f.

## Verdict
Backend correction READY for frontend integration. All three demonstrated findings EV-BR-1/2/3 are closed in this reviewed delta. This does not claim whole-feature/browser/mailbox/physical-iPhone readiness. Initial report is preserved unchanged as evidence of actual defects; its NEEDS WORK describes the earlier revision.

## Actual independent rerun
Read both changed productionfiles and new/updated regressions. Confirmed guards now use Fastify's matched canonical routeOptions.url; privacyhook is installed before limiter and request boundary beforeparse, route bodyLimit4096 retained. Delivery outcome persistence failure after send is explicitly503 email_delivery_unknown while proof/cookie remain usable. ID predicate accepts bounded printable ASCII and rejects Unicode whitespace/control as ambiguous2xx. Database store/session/consume/schema implementation is byte-identical to the independently assessed central invariants.

Source atreviewworktree had no concurrent writer. Own reviewer n4_test database32776, Node22 pinned dependencies, no production URLs/credentials/actualmail/DNS. Executed tests/unit/email-verification.test.ts:35/35 pass, exit0; tests/integration/email-backend-review-adversarial.test.ts plus email-verification.test.ts:31/31 pass across2files, exit0. Rawlogs retained privately root-rerun-unit.log/root-rerun-pg.log. Named cases cover encoded hostile/missingOrigin register/confirm/existing send, encoded authme no-store, Content-Type/parser/bodylimit/early429 privacy, providerUnicodeIDs, actual post-send DB write failure with usable proof, revocation and app DML-vs-DDL roles. These reruns exercise the original three failures and new affected boundaries; no unrelated suite repeated.

## Outstanding next unit
Frontend mandatory pending outcome in both settings and invitationform; fixed confirmationpages with earliestfragmentclear/no inheritedTelegram; no-store/no-referrer and decoded-route aliases; current/cross-context passwordproof; focus refresh preserving actor-bound privacy outcomes; end-to-end synthetic mail capture. Domain unconfigured means actual production sendingdisabled and no successful newemailregistration until configured. Final integrated release and actual CSP/browser checks remain necessary.
