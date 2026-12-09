# Уточнения и стратегия проверки

## Зафиксированные решения

- Referral visit = успешное принятие deeplink, не HTTP requests/уникальные люди. Explicit не visit;
  повторный same-code conflict не новое событие. Сохраняются legacy transitions=card_view/conv.
- Install = первый enqueue session, не факт установки PWA. Durable marker seeded from real old
  install нужен, чтобы повторный скан старой сессии не породил новое install. Старые null не чинятся.
- Данные прошлых окон могут быть неполны; новые счётчики не доказывают cohort conversion.
- Currency RUB/копейки, negative balances допустимы. Due может быть отрицательным по существующей
  функции; UI не обещает перевод отрицательной суммы. Rate/hold/calendar не переопределяются.
- Cursor содержит точный DB timestamp и id, ≤512 bytes. SQL tuple order, не offset и не JS millis.
  Между page requests нет общей long-running транзакции; refresh начинает новую историю.
- Новое first-paid none запрещает позднее назначение. needs_review фиксирует существовавшее
  attribution decision, но не начисление. Первая обработанная success имеет приоритет; retroactive
  provider paid_at не переоткрывает lock. Legacy без доказательств — unresolved, не fabricated none.

## Матрица критериев и будущих тестов

Имена ниже — задания реализации, НЕ выполненные тесты. Предпочитать расширение существующих файлов;
если тест относится к новому модулю, создать узкий integration/concurrency файл.

| Критерий | Слой | Проверка |
|---|---|---|
| AC1 | unit + browser | Свои active/blocked/none/multiple, APP_ORIGIN path, clipboard reject/manual select |
| AC2 | API integration | Cookie/Bearer auth matrix, foreign ids, hostile query/Host, recursive отсутствие PII, no-store |
| AC3 | integration + concurrent PG | Accepted deeplink only, concurrent same session/rollback, no old event mutation |
| AC4 | concurrent PG | 2..20 первых enqueue и same-key retry → marker=1,event=1; rejected/null; rollback=0 |
| AC5 | integration | Rolling day/week/all, threshold 0/29/30, preserved activation/share/card_view, смена кода |
| AC6 | unit + integration PG | 201/205/1001 entries, old payouts/clawbacks, empty/negative, maturity equality, Moscow boundary |
| AC7 | API + browser | Equal microsecond timestamps, page count 205 once, limit 1/100/0/101/array/fraction, malformed/oversize/foreign cursor, refresh/account switch |
| AC8 | integration PG | A first-paid → B code on another device → canceled/expired/refund → new subscription remains A |
| AC9 | integration PG | First none then activated late; review/unknown fee/nonpositive net snapshot without automatic commission |
| AC10 | concurrent PG + migration | Same/different payment races, rollback, fake webhook no writes, self, legacy unique/no/conflicting locks, immutable ledger hash |

## Повторное использование тестов

`tests/integration/partner/{dashboard,apply-code,activation-production-wiring,activate-attribution}.test.ts`,
`tests/concurrency/partner/{apply-code-session,activate-vs-apply}.test.ts`,
`tests/integration/payments-webhook.test.ts`, `tests/concurrency/payments-webhook-parallel.test.ts`,
`tests/unit/source/commission.test.ts`, `tests/unit/partner/dashboard-server-authority-guard.test.ts`.
Поведение pagination/first-paid добавить через реальные API и PG, не regex как единственное доказательство.
Текущий dashboard server-authority guard не ослаблять ради owned referral_links в earnings.

## Обязательные отрицательные и мутационные варианты

1. Вернуть LIMIT 200 в агрегат → AC6 красный; восстановить → зелёный.
2. Убрать install marker uniqueness/transaction или code_id → AC4 красный; восстановить → зелёный.
3. Искать fixed только по subscriptionId/игнорировать none → AC8/9 красные; восстановить → зелёные.
4. Вставить чужой partner_id из cursor/query → AC2/7 красные; восстановить → зелёные.
5. Перенести dedup после продления → concurrent/replay payment проверка падает; вернуть → зелёный.
Записывать команды, коды и red/green в runtime completion; сейчас этих результатов нет.

## Риски и границы

Денежный snapshot и новый account lock меняют критическую транзакцию: review должен проверить
lock order с существующим account erasure/enqueue/renewal, side effects duplicate webhook и retry.
Исторические conflicts/unresolved нельзя «исправить» текущей атрибуцией или массовым доначислением.
Backfill проверяется на отдельной synthetic базе, не production. Новые таблицы не раскрываются
партнёру; нужен безопасный внутренний aggregate count unresolved в техотчёте, без персональных списков.
Большой ledger агрегируется в БД; непроверенная производительность не объявляется p95 SLA.
История с null attribution остаётся честно неполной. UI/browser mock не доказывает платежный контур.
