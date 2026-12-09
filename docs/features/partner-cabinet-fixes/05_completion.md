# План поставки и граница готовности

Текущая стадия: документация PLAN/VALIDATE. Runtime implementation, runtime tests, independent
code review, live E2E, deploy и owner acceptance НЕ выполнены этой единицей. Наличие этого файла
не означает завершённую продуктовую фичу и не меняет feature-register/roadmap.

## Ограниченный порядок реализации

1. Перечитать audit/spec и latest main; при drift сначала обновить доказательства. Сохранить docs
   в отдельном checkout; не менять настройки платежей, user locks или общие root manifests.
2. Подготовить минимальный preview существующего кабинета: собственная ссылка + статус + копирование,
   точные подписи воронки, Load more/refresh. Зафиксировать loading/error/blocked/none/account-switch.
3. DB/helper unit: additive migration marker/decision/enum/index, deterministic synthetic backfill;
   account-scoped first-paid transaction. Независимая review проверяет историю и lock ordering.
4. Event unit: referral_visit внутри apply; marker/install внутри настоящего enqueue; dashboard
   additive metrics + filters. PG concurrency/rollback, regression quota/activation/consent.
5. Earnings/UI unit: all-ledger aggregates, cursor decoder/keyset, no-store/ownership, new types,
   link block/copy fallback/history states. Не трогать owner payout controls, delivery, pricing.
6. Интеграция: точные AC1..10 tests, mutations red/green, typecheck/lint/build; независимое ревью
   по согласованному контракту без заявления несуществующей model-family независимости.
7. После успешных проверок — отдельная разрешённая задача стенда и browser E2E; реальных денег,
   выплат и сообщений не отправлять. Коммит проверенного артефакта и точная квитанция coordinator.

## Проверки реализации

Запускать unit/targeted сначала; concurrency только в allowlisted реальной test DB отдельного
compose-проекта, не `n4-tarelka`. Применимые test helpers и create-test-database guard обязательны.
Общий gate: npm test, npm run typecheck, npm run lint, npm run build; targeted PG tests из
04_refinement; scripts/check-env-wiring.sh и неизменённые quota/security/ownership guards.
Повторный общий suite нужен после новых runtime изменений, не вместо целевых денежных сценариев.
No external provider/sender calls; deterministic fake adapters. NFR performance измерять, не выдумывать.

## Выход и откат

Новая схема additive: rollback кода сохраняет decision/marker/ledger; таблицы/данные не удалять.
Откат старого writer разрешается только после оценки утраты account-wide first-paid защиты:
бездумный возврат старого accrue возобновляет дефект. Для аварийного режима отключить новые
автоначисления существующим безопасным operational способом, отдельным поручением; не менять
платежные режимы как часть docs unit. Единица реализации должна описать точный safe rollback
по фактической миграции до выкладки. Сначала миграция, затем writers, потом UI; enum используемый
в data DML вводить отдельным commit мигратора согласно PostgreSQL transaction semantics.

## Критерий завершения будущей реализации

Каждый AC имеет реальный test path/title/command/exit на точной ревизии; деньги и ownership
проверены отрицательными/конкурентными сценариями, мутации red/green приложены. No pending review
findings; migration preserves historic ledger; browser проверяет clipboard denial и account switch.
Не заполнять машинный `Criterion coverage` таблицей придуманных test titles до появления тестов.
Официальные completion/review gates запускаются только после этих артефактов. Бэклог обновляет
integration owner после фактического результата; этот PLAN не объявляет карточку done.

## Фактически проверено в PLAN

- Official p-replicator 1.13.2 full-checkout traceability: PASS всех 15 feature contours;
  новая фича: 17 declarations =17 exact algorithm claims, без missing/orphan.
- SHA-identical regular-file view только этой фичи: traceability/report-revision/criterion-scenarios
  PASS, 10 AC имеют имена SC. Это не проверка старых validation reports всего проекта.
- OpenSpec 1.15.0 strict noninteractive validation этой заявки: PASS.
- dz 0.8.64 skills-verify --static: PASS 4 project skills; это layout proxy, не runtime registration.
- Existing root growth-trace: PASS 7 seeds; это linkage, не построенная аналитика/рост.

Точные stdout, exit codes, входные/выходные SHA-256 и commit переданы в file receipt координатору.
Unit/integration/build/browser проверки не запускались: изменены только документы. Их будущая
матрица выше остаётся незакрытой. Root roadmap/feature board/status не менялись.
