# Requirements Testability Analysis
Spec revision: sha256:0efb4aa823dee9f3171e86395be63834d9f5b1d79bbb2ab9f55131a1dcf340d3
Reviewer family: codex
Reviewer: /root, independent of PLAN writer /root/partner_cabinet_audit_plan.
Date: 2026-12-09; exact PLAN commit37ea7bf. Scope partner-cabinet-fixes.

## Independent acceptance of PLAN
Verdict: READY for IMPLEMENT, not runtime/release acceptance. Independently read specification, algorithms, architecture/refinement, audit and existing earnings/scans/payment/accrual code. Four source gaps remain; existing activation/share attribution is preserved rather than misreported absent. Ten exact ACs have BDD and no blocking-floor gap. Author self-validation retained separately as author-validation-report.md; scoring/evidence reproduced below after independent source inspection.

Implementation obligations:
- Reject inactive stored account before returning own earnings/codes, not merely non-null accountId; no actor from query/cursor.
- Keep provider verification outside transaction before any mutation; account lock before other monetary row locks and duplicate protection BEFORE extending subscription, including distinct webhook events for the same provider payment.
- Account decision includes none and review/nonpositive-net cases; legacy unresolved remains unresolved, never invented partner/retroactive accrual. Refund behavior itself remains a separate payment task.
- PostgreSQL ADD VALUE migration019 must commit before runtime uses referral_visit; no same-transaction index/constraint/INSERT using the new enum literal.
- Monetary aggregates reproduce existing payout formulas on the full ledger with safe integer validation; lossless DB timestamp cursor, explicit all-ledger totals vs page history.
- New referral_visits counts successful deeplink acceptance only. Visible naming/history warning must not call it all clicks, unique users or a measured cohort conversion; ratios may exceed1 with rolling windows/source differences, do not imply otherwise.
- Actor changes invalidate loaded UI; clipboard failure retains manual readable URL without false copied status.
- No real payments, payout, notifications, ledger backfill or external calls permitted by QA. Dedicated allowlisted n4_test database is ready; meaningful concurrent PG tests required.

## Results

| Story | Ценность | INVEST /50 | SMART /30 | Quality /20 | Base | Security | Adjusted | Status |
|---|---|---|---|---|---|---|---|---|
| US-001 | Получить и распространить свою ссылку | 50 | 25 | 20 | 95 | +5 | 100 | READY |
| US-002 | Понимать смысл и атрибуцию воронки | 46 | 25 | 20 | 91 | +5 | 96 | READY |
| US-003 | Проверить все деньги и историю | 50 | 25 | 20 | 95 | +5 | 100 | READY |
| US-004 | Сохранить первое закрепление при возвращении | 42 | 25 | 20 | 87 | +5 | 92 | READY |

INVEST в порядке I/N/V/E/S/T: US1/3=8/8/10/8/8/8; US2=8/8/10/4/8/8 (enqueue/growth seam),
US4=8/8/10/4/4/8 (migration/locking больше одной узкой единицы, разбиты в completion).
SMART во всех: 6/8/6/5/0. Событийный момент задан, но новый latency/deadline SLO не придуман,
поэтому Time-bound=0. Quality=10 traceability +10 completeness на реальных AC ниже.
Security +5 дан за конкретные session/account authority, input bounds, no-store, webhook order и
privacy требования/negative BDD. Growth +5 root linkage учтён отдельно, не увеличивает story score:
проверены 7 existing seeds в root Specification, это не достигнутые метрики роста.

## Criterion scenarios

| Criterion | Scenario |
|-----------|----------|
| AC-partner-cabinet-fixes-1 | SC-US-001-1 Собственная active/blocked/none ссылка и clipboard отказ |
| AC-partner-cabinet-fixes-2 | SC-US-001-2 Чужой id, Host/query injection и auth matrix |
| AC-partner-cabinet-fixes-3 | SC-US-002-1 Successful deeplink против explicit/error/concurrent retry |
| AC-partner-cabinet-fixes-4 | SC-US-002-2 Concurrent first enqueue, rejected/null и rollback |
| AC-partner-cabinet-fixes-5 | SC-US-002-3 Rolling windows, code change и threshold 0/29/30 |
| AC-partner-cabinet-fixes-6 | SC-US-003-1 Полный ledger >200, negative и maturity boundary |
| AC-partner-cabinet-fixes-7 | SC-US-003-2 205 equal-time entries, cursor bounds/isolation и switch |
| AC-partner-cabinet-fixes-8 | SC-US-004-1 First A, late B, возвращение и новая подписка |
| AC-partner-cabinet-fixes-9 | SC-US-004-2 First none/needs_review/unknown net и поздний код |
| AC-partner-cabinet-fixes-10 | SC-US-004-3 Replay/race/rollback/self/legacy без выдуманного прошлого |

## Цитаты, обосновывающие Testable и Completeness

Источник всех цитат — 01_specification.md под соответствующим AC heading.

- US1, AC1: «Clipboard failure даёт ручное выделение без ложного успеха»; AC2: «401/403 по роли
  либо только B, без чужих данных/исполнения». Есть happy, blocked/empty и hostile/auth варианты.
- US2, AC3: «ровно успешный deeplink даёт один referral_visit A»; AC4: «rollback даёт ноль»;
  AC5: «знаменатель 0/29 даёт insufficient_data, 30 — число». Есть false/duplicate/concurrent случаи.
- US3, AC6: «равны независимой сумме полного ledger ... не сумме страницы»; AC7: «все исходные
  205 id встречаются ровно раз ... плохой ввод 422». Есть boundary, privacy и failure cases.
- US4, AC8: «последующие допустимые комиссии идут A, прежние записи неизменны»; AC9: «none не
  превращается в партнёра»; AC10: «Rollback не оставляет решения без своего платежа».
  Есть fresh/legacy/review/self/concurrency/rollback варианты.

Traceability обоснована полной таблицей Criterion scenarios, а не наличием FR в тексте.
Алгоритмы покрывают все 10 SC; официальный gate доказывает только согласованность machine key sets.

## Обязательные security BDD

1. Auth bypass: Given нет cookie/Bearer или сессия анонимная; When GET earnings/dashboard;
   Then 401, без private body. Given вошедший nonpartner; Then 403, без чужих данных. Это AC2.
2. Injection: Given SQL/HTML/javascript/protocol-relative URL в query/cursor/Host; When запрос
   или render/copy; Then параметры валидируются, SQL placeholders, labels как text, URL из APP_ORIGIN,
   никакого выполнения/внешнего назначения. Это AC1/2/7.
3. Cross-owner: Given B знает code/id/cursor A; When читает страницы/меняет query;
   Then все SELECT ограничены resolved B, ответы/ошибки не выдают A; account switch очищает UI. AC2/7.
4. Provider forgery: Given поддельный/неподтверждённый success; When webhook принят;
   Then provider verification до write/dedup, payments/decision/commission неизменны. AC10.
Новый auth endpoint не вводится, поэтому brute-force login/rate-limit numeric policy этим изменением
не создаётся; действующий admission/anti-fraud не ослабляется, repeat/races отдельно покрыты AC3/4/10.

## Уточнения и ограничения перед runtime

- Referral semantics выбраны явно: accepted deeplink, а не все клики. Старое transitions/card_view
  сохраняется; новую конверсию нельзя выдавать за историческую/когортную.
- Legacy backfill переносит только известные однозначные locks. Legacy_unresolved требует отдельного
  reconciliation процесса, не owner approval на уже порученную кодовую работу и не выдуманной комиссии.
- INSTALL marker и first-paid decision должны быть проверены на настоящей allowlisted PG базе.
  Добавочная схема/lock order и enum transaction boundaries остаются предметом реализации/review.
- Keyset page не обещает единый snapshot на долгую цепочку запросов; денежные суммы каждого запроса
  читаются полностью и согласованно. Требуется lossless timestamp, не JS Date truncation.
- Browser preview/clipboard/account switch и независимое ревью ещё не выполнены. Их не заменяют
  scores, mock API или сохранённый OpenSpec. Runtime receipt должен назвать точную ревизию/команды.

## Механические проверки

Официальный p-replicator 1.13.2 check-pipeline-gaps.sh, неизменённый SHA256
06e3dae22c533a81732b9870ae42d6b80b6e8419b3c90e11e1910e2a46888be8:
traceability на полном checkout PASS, включая 17 keys новой фичи. Report-revision и
criterion-scenarios проверяются на SHA-identical regular-file scoped view этой фичи; старые
validation reports всего проекта не объявляются проверенными. Фактические команды/выводы,
input/output hashes и exit codes хранятся в приватной audit-plan квитанции запуска.
OpenSpec strict проверяет структуру delta; не доказывает, что реализация соответствует ей.
