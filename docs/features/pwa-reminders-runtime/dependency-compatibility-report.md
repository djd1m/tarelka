# Dependency compatibility verification — 2026-12-09

Result: the repaired dependency candidate passes the compatibility checks below. This is a dependency/build verification, not approval of PWA implementation, push activation, deployment, or real provider use.

Verification source: `ffe86a139e46ca3e45fb186acdbc5c6f21219143` on `review/pwa-dependency-compat-20261209`. This contains candidate `03a3794`, root repairs `23237c9` / `6f8aca9` (local cherry-picks `a0eea9f` / `ffe86a1`), and fixture-only commit `ea44651`. Unit/type/lint and PostgreSQL began at `ea44651`; the only subsequent change is the build command in root `package.json`. `git diff ea44651 ffe86a1 -- apps packages tests` is empty. The final build, negative build control and built-web checks use `ffe86a1`.

All installation and execution used this worktree's own regular `node_modules`, Node `22.23.5`, host npm `9.2.0`, and a separate guarded `n4_test` PostgreSQL container. No production environment, database, provider, or deployment was used. Evidence is private under `/var/lib/tarelka/four-features-20261209/pwa-runtime/dependency-compatibility/`.

## Installed dependency graph

Two actual `npm ci --no-audit --no-fund` installations succeeded; the second consumed the repaired lockfile. `npm ls --all` exits 0. Installed and locked versions agree: API/root-test Fastify `5.12.8`, `web-push 3.6.7`, `@types/web-push 3.6.4`, Next `15.5.29`, Next's PostCSS `8.5.28`, `fast-uri 3.1.9` / `4.2.4`, and `source-map-js 1.3.0`. Root Fastify is explicitly a development dependency because repository tests import it directly; the API keeps its production dependency. There is one hoisted Fastify and no stale nested API copy. No integrities were manually fabricated.

`npm audit --omit=dev --json` reports **0** production dependency findings. The full audit reports **19** findings: 11 moderate, 5 high and 3 critical, in the existing development/test tool graph (Vitest/tinypool, Vite, ESLint/minimatch, MinIO/parser chain, cross-spawn and YAML). Every advisory's installed node version matches baseline `6846` (`dev-advisory-baseline-comparison.json`). The complete development tree is **not clean**; no forced audit fix or major upgrade was applied. Audit JSON counts are authoritative; host npm's exit status alone is insufficient here.

## Executed checks

| Check | Actual result | Evidence filename |
|---|---|---|
| Fresh repaired `npm ci`; `npm ls --all` | Both exit 0 | `npm-ci-final.log`, `dependency-tree-final.log` |
| `npm test` | 100 files; 946 passed, 2 existing skips | `unit-final.log` |
| `npm run typecheck`; `npm run lint` | Both exit 0 | `typecheck-final.log`, `lint-final.log` |
| `npm run build` | Exit 0; shared, DB, API, recognizer and Next all build with no compiler errors | `build-final.log` |
| Real PostgreSQL selected integration/concurrency | 52 unique files, 281 passed, exit 0 | `postgres-final.log`, `selected-postgres-files.json` |
| Built Next HTTP: `web-manifest`, `web-result-route`, `web-diary-route` | 8 passed, exit 0 | `built-web-final.log` |
| Native web-push request builder from this clean consumer, with HTTP/HTTPS/DNS tripwires | `aes128gcm`, 194 encrypted bytes; 0 network attempts | `builder-smoke-independent.json` |

PostgreSQL coverage includes mandatory email proof and the three independent proof-purpose cases; encoded Origin/parser/privacy boundaries; email/Telegram/session lifecycle; ownership and calendar metadata; lifetime Free budgets; partner attribution, first-paid decisions and migration history; fake payment webhook deduplication and 20-way concurrency; consent/erasure state and metadata; diary races; quota, escalation, leases and renewals; migrations on a fresh scratch database and actual application-role restrictions. Mail uses the explicit capture adapter and payments use the explicit fake provider. Database `pgcrypto` was installed only in the isolated test database for legacy fixture digests.

The two unit skips are the existing real-USDA-dump checks in `tests/unit/food-synonym-seed.test.ts`; `FDC_DUMP_DIR` was not supplied. They are not passed tests.

## Defects found and discriminating controls

1. Clean installation of `03a3794` put Fastify only under `apps/api/node_modules`, leaving root tests unable to import it and root cookie-plugin type augmentation unable to resolve it. Initial unit result: 945 passed, 2 skipped, one failed suite; typecheck and API compilation failed. Root repair explicitly declares the root test dependency and regenerates the lockfile. The repaired clean installation passes.
2. The original build printed API compiler errors yet returned 0. Splitting `--workspace` invocations still returned 0 under host npm 9: `runWorkspaces` catches errors, sets `process.exitCode`, then its exit handler calls `process.exit(undefined)` on Node 22. Both false-success logs are retained (`build.log`, `build-negative-control.log`). The final build uses five ordered `npm --prefix <package> run build --workspaces=false` calls joined by `&&`. An actual temporary API type error now makes **the project `npm run build` exit 2 before recognizer/web run**. The probe was removed in `finally`; the manifest remained unchanged; the subsequent complete build passes (`build-negative-control-final.json`).
3. The old escalation-provider fixture seeded all 20 sessions on one IP prefix. Its source and recognizer/DB sources are unchanged from `6846`. The reproduced failure records shared Free-IP usage 10, ten `quota_exhausted_user` results, ten `no_food_matched` results, and zero escalations. The authorized fixture-only repair gives each session a distinct synthetic benchmark `/24`; production Free limits and account state are unchanged. The real provider-adapter counter now observes exactly one escalation. Temporarily removing **only** the shared escalation counter makes the same test fail with **20 instead of 1**. The original `scan-quota.ts` SHA-256 before/after is `907b98bdec87458b19a02a3318c624f7f330ce9d7d36a6902ce138c579881210`; source was restored before green verification (`escalation-negative-control.json`). The separate atomic fourth-counter test also passes.

## Limits

The full integration suite was not claimed. Physical S3/MinIO is unavailable at the isolated storage endpoint; these physical-store suites were not run and are not passed:

- `tests/integration/erasure-job.test.ts`
- `tests/integration/photo/purge-orphans.test.ts`
- `tests/integration/routes/scans.test.ts`
- `tests/integration/routes/scans-object-ownership.test.ts`
- `tests/integration/routes/scans-correct.test.ts`
- `tests/integration/share-cards-route.test.ts`
- `tests/integration/public-card-page.test.ts`
- `tests/concurrency/scans-routes.test.ts`
- `tests/concurrency/share-card-idempotency.test.ts`

Existing injected storage adapters in selected tests prove routing, metadata and transaction contracts only, not physical file persistence/deletion. No product fixtures were replaced to manufacture physical-store results. An extra `scripts/check-env-wiring.sh` invocation returned 2 because this disposable worktree has no deployment secrets for Compose interpolation; it was not counted as passed. No production `.env` was loaded to make it pass.

No physical iPhone delivery, live Telegram, real email transport, live model calls or charges were tested. The offline push-builder check proves request construction only; it sends no push and establishes no permission, scheduling, OS delivery or activation behavior.

## Exact selected PostgreSQL files

The executed command is `node_modules/.bin/vitest run --config vitest.integration.config.ts` followed by these 52 paths, sequential between files with real concurrency inside the named race suites:

```text
tests/concurrency/account-delete-race.test.ts
tests/concurrency/auth-telegram-parallel.test.ts
tests/concurrency/confirm-diary-entry-parallel.test.ts
tests/concurrency/get-diary-day-consistency.test.ts
tests/concurrency/lease.test.ts
tests/concurrency/partner/activate-vs-apply.test.ts
tests/concurrency/partner/anti-fraud.test.ts
tests/concurrency/partner/apply-code-session.test.ts
tests/concurrency/payments-webhook-parallel.test.ts
tests/concurrency/portion-vs-delete-race.test.ts
tests/concurrency/quota-parallel.test.ts
tests/concurrency/recognize/escalation-parallel.test.ts
tests/concurrency/renewal-lease.test.ts
tests/concurrency/set-portion-parallel-indices.test.ts
tests/concurrency/share-card-consent-race.test.ts
tests/integration/account-delete.test.ts
tests/integration/auth-email.test.ts
tests/integration/auth-telegram.test.ts
tests/integration/authenticated-scan-ownership.test.ts
tests/integration/cabinets.test.ts
tests/integration/calendar-photo-markers.test.ts
tests/integration/confirm-diary-entry.test.ts
tests/integration/consent.test.ts
tests/integration/day-totals-guard.test.ts
tests/integration/db-roles.test.ts
tests/integration/delete-diary-entry.test.ts
tests/integration/device-session.test.ts
tests/integration/diary-photo-metadata.test.ts
tests/integration/email-backend-review-adversarial.test.ts
tests/integration/email-final-review.test.ts
tests/integration/email-verification.test.ts
tests/integration/enforce-before-diary-write.test.ts
tests/integration/get-diary-day.test.ts
tests/integration/health.test.ts
tests/integration/initdata-replay.test.ts
tests/integration/lifetime-free-trial.test.ts
tests/integration/migrations.test.ts
tests/integration/notifications.test.ts
tests/integration/partner-cabinet-fixes.test.ts
tests/integration/partner-cabinet-migration.test.ts
tests/integration/partner/activate-attribution.test.ts
tests/integration/partner/activation-production-wiring.test.ts
tests/integration/partner/anti-fraud-ip-consistency.test.ts
tests/integration/partner/apply-code.test.ts
tests/integration/partner/dashboard.test.ts
tests/integration/partner/normalize-code.test.ts
tests/integration/payments-webhook.test.ts
tests/integration/rate-limit.test.ts
tests/integration/recognize/escalation-provider-concurrency.test.ts
tests/integration/set-diary-entry-portion.test.ts
tests/integration/subscription-tier.test.ts
tests/integration/telegram-browser-login.test.ts
```
