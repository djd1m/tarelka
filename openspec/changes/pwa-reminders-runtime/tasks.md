# PWA runtime — task ledger

## 1. PLAN

- [x] 1.1 Прочитать исходный design scope/validation и реальные manifest/auth/quota/erasure seams.
- [x] 1.2 Проверить первичные browser/Node/WebPush источники на2026-12-09.
- [x] 1.3 Записать пять SPARC ролей, API/schema/lock/identity/retention/send boundaries и10SC.
- [x] 1.4 Разбить R0–R7 с one-writer locks и отдельной A1 activation; сохранить старый design report.

## 2. Независимый VALIDATE — перед кодом

- [ ] 2.1 Root/reviewer проверяет exact runtime specification hash, INVEST/SMART и10AC→SC.
- [ ] 2.2 Закрыть blocking findings; не использовать старое design READY как runtime approval.
- [ ] 2.3 R0 сверяет финальный email/source base, dependency pin/audit и резервирует migration number.

## 3. IMPLEMENT — только после2

- [ ] 3.1 R1 public SW/install/icon и R2 state/API/schema в раздельных файлах/receipts.
- [ ] 3.2 R3 central identity/erasure revoke по согласованному lock order после освобождения auth files.
- [ ] 3.3 R4 local-time queue и настоящий encrypted WebPush sender CODE, disabled/test/live selector.
- [ ] 3.4 R5 optional preferences/current budget/meal question и native API stubbed browser QA.
- [ ] 3.5 R6 single-writer wiring/CSP/config/compose/logs/package lock, mode disabled.
- [ ] 3.6 Run isolated PostgreSQL concurrency, localTLS transport, cache/identity/browser/negative guards.

## 4. REVIEW / code readiness

- [ ] 4.1 R7 независимый review на финальном commit/hash,10AC evidence, blockers закрыты.
- [ ] 4.2 Интегрированные tests/lint/typecheck/build и rollout/killSW/cleanup rollback rehearsal.
- [ ] 4.3 Code-ready только по реальным результатам; live delivery отдельно unverified.

## 5. Отдельная live activation — не в текущем PLAN

- [ ] 5.1 A1 авторизованный opted-in test device, secret configuration/finite endpoints/subject.
- [ ] 5.2 Реальная установка/permission/controlled send/click/disable/expiry на iPhone и browser matrix.
- [ ] 5.3 Включение только явно выбранным пользователем категориям/временам; нет bulk enrollment.

Ни VAPID/private values, ни реальные permission/provider requests, push/email/DNS/production
изменения не выполняются этим docs-only change. Отчёт PLAN не является delivery evidence.
