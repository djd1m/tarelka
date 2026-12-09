# Компактные настройки — implementation plan

Один feature swarm, последовательность PLAN → независимый VALIDATE → IMPLEMENT → независимый REVIEW. Эта PLAN-единица пишет только `docs/features/settings-compact/` и `openspec/changes/settings-compact/`; root docs/roadmap/runtime не меняются. Пользователь разрешил автоматическое продвижение; вопрос нужен только при действительно отсутствующем необходимом решении.

| Шаг / owner | Зависимость | Конкретный выход / проверка | Момент |
|---|---|---|---|
|1 PLAN unit|Mock/review + source 8080cd3|5 SPARC roles, brief, AC/SC mapping, OpenSpec; docs validation and terminal receipt|До VALIDATE|
|2 Independent validator|Exact PLAN commit|Requirements-validator report with spec SHA, AC quotes/mapping, score/blockers; OpenSpec check|До runtime edits|
|3 Implementation owner — account state|Validated spec|One strict settings reader/controller; honest me/logout and stale-result handling; unit behavior evidence|Первый runtime chunk|
|4 Implementation owner — shell/auth|3|Compact header/rows/role labels; modal email form+notice; existing Telegram behavior/config/nonce; scoped CSS|После controller|
|5 Implementation owner — privacy/legal|3–4|Details + separate confirmations; honest guest explanation; outcomes outside disclosure; real legal new-tab draft preserved|После modal contract|
|6 QA / implementation owner|3–5|Meaningful component/unit checks, browser 28 base profiles plus targeted failure/race/keyboard/legal; test/lint/build logs|До REVIEW|
|7 Independent reviewer|Exact implementation commit + receipts|Security/functional/style review and closure of blocker/high; no fictitious live auth/deletion claims|До merge|
|8 Integration/release owner|1–7 terminal receipts|Read evidence, integrate by explicit revision, update factual completion receipt; push/deploy only if separately authorized|После REVIEW|

## Proposed runtime touch set

`apps/web/app/settings/page.tsx`, `settings-auth.tsx`, `email-auth.tsx`, `delete-data.tsx`; new settings-local strict request/state helper, scoped stylesheet, optional shared settings-only modal. `telegram-login-button.tsx` only if a narrow prop/style seam is required, keeping production auth flow intact. New focused tests/browser harness and artifacts are owned by IMPLEMENT/QA. No package/dependency/API/DB/env change is planned. Root SiteFooter/LegalLinks reuse is preferred to edits. Keep `auth-request.ts` shared contract stable by a settings-local strict me/logout adapter.

## Reviewable chunks

1. State/read/error/pending unit behavior, including accepted credentials+failed me and failed logout.
2. Compact presentation + auth modal + scoped responsive CSS;7 states and duplicate-route count.
3. Privacy confirmations/outcome + legal/tab + keyboard; negative mutation tests.
4. Browser/regression evidence, fixes and exact feature completion receipt. Tests/lint/build must be executed after final code changes; do not turn docs completion into runtime completion.

## Stop conditions and scope guard

Missing required real API semantics, changed backend auth/delete/role/trial/consent behavior, new paid/email provider, or introduction of verification/calendar/cabinet functionality requires revisiting this plan. Routine component names, CSS grouping and test harness choices are implementation decisions. Failed me, guest delete mismatch and logout failure have explicit decisions in the spec and do not require new user confirmation.

## Plan checks

- OpenSpec `validate settings-compact --strict`; use installed Node 22 and OpenSpec CLI; store exact output/exit in external receipt.
- Machine headings exactly FR-settings-compact-1…12 plus AC-settings-compact-1…12 and standalone algorithm claims have equal, unique sets.
- Every AC 1…12 maps to named full SC; all 20 BDD scenarios exist, each with Given/When/Then.
- Relative documentation links resolve; no TODO/template placeholders; git diff --check; only owned docs paths staged.
- Commit coherent PLAN; record exact SHA and hashes in `/var/lib/tarelka/four-features-20261209/settings-compact/receipts/plan.md`, ending terminal status. Independent validator receives that commit. No product tests are claimed for this docs-only work.
