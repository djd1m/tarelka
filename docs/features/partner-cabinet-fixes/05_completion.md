# Реализация и авторская проверка — 09.12.2026

Реализация выполнена в изолированном checkout от frozen dispatch `82af8c3`.
Specification SHA256: `0efb4aa823dee9f3171e86395be63834d9f5b1d79bbb2ab9f55131a1dcf340d3`.
Независимый code/security REVIEW, интеграция в main, deployment и production acceptance ещё не
выполнены. Root feature board/roadmap не менялись. Платёжные настройки, реальные платежи,
выплаты и сообщения не выполнялись; provider/storage в QA — синтетические адаптеры.

## Что изменено

- Earnings разрешает только active account из cookie/Bearer; собственные существующие ссылки
  строятся из обязательного APP_ORIGIN. Кабинет показывает active/blocked/none, копирование и
  ручной fallback. GET не создаёт коды; growth dashboard по-прежнему без code/денег.
- Новый referral_visit записывается только при successful deeplink apply в той же транзакции.
  Install — один first enqueue/session с durable marker и допустимой server attribution; marker,
  event, recognition/quota коммитятся вместе. Старые события/дубли не переписываются.
- Новые referral_visits/link_conversion отделены от legacy card_view/conv. UI честно объясняет
  принятие кода, первый скан, rolling windows и неполную историческую атрибуцию; доля не когортная.
- Все денежные итоги — full SQL SUM; bounded history default50/max100, tuple created_at/id,
  lossless microseconds, strict canonical cursor ≤512 bytes, safe integer копеек. Каждый ответ
  читает суммы/страницу в REPEATABLE READ; paging не обещает единый snapshot на несколько запросов.
- Account-wide INSERT-only decision фиксирует fixed/none до needs_review/nonpositive-net return.
  Новые подписки наследуют lock; self проверяется повторно. Duplicate payment проверяется до
  subscription extension, включая повтор с отсутствующим прежним event claim. Account FOR NO KEY UPDATE раньше
  monetary rows; global scan budget не запрашивается. Inactive account даёт retryable503 с rollback,
  а не навсегда занятый dedup key. Refund тоже берёт account до payment/subscription row locks.
- Миграция019 добавляет enum/marker/decision/index; backfill создаёт только dedup markers и
  переносит однозначные существующие subscription locks. Paid history без доказательства/с конфликтом
  — legacy_unresolved, без новых автоначислений. Ledger/event rows неизменны. App role может
  SELECT/INSERT decision, но UPDATE/DELETE отозваны. Новый enum используется только после commit.
- UI сбрасывает private panels при blur/visibility/storage/focus и обнаруженной смене actor_key;
  generation fence отвергает старые ответы. Чужой cursor не задаёт область данных.

## Ограниченное уточнение активного аккаунта

При проверке реальных trust boundaries обнаружены прежние admission paths без accountStatus:
`routes/admin.ts` requireOwner, `routes/payout-details.ts`, `routes/exports.ts`, `routes/notifications.ts`.
Координатор явно включил их в этот фикс. До owned SELECT/UPDATE теперь требуется active account;
owner policy404, partner401 и notifications GET200/empty остаются прежними. Private responses no-store.
Один cookie/PG matrix проверяет active200/успешные synthetic writes, затем erasing/erased denial,
неизменные ledger, payout details и unread notification. Новых ролей/сервисов/выплат не добавлено.

## Criterion coverage

| Criterion | Test file | Test title |
|---|---|---|
| AC-partner-cabinet-fixes-1 | tests/browser/partner-cabinet-fixes.mjs | injected clipboard denial manual selection |
| AC-partner-cabinet-fixes-2 | tests/integration/partner-cabinet-fixes.test.ts | AC1 AC2 own links active blocked empty and inactive actor remain private |
| AC-partner-cabinet-fixes-3 | tests/integration/partner-cabinet-fixes.test.ts | AC3 accepted deeplink emits one prospective visit under competing retries |
| AC-partner-cabinet-fixes-4 | tests/integration/partner-cabinet-fixes.test.ts | AC4 parallel actual enqueue emits one attributed install and retry does not duplicate |
| AC-partner-cabinet-fixes-5 | tests/browser/partner-cabinet-period.mjs | day20 survives blur/focus |
| AC-partner-cabinet-fixes-6 | tests/integration/partner-cabinet-fixes.test.ts | AC6 full ledger oracle includes old debt and inclusive Moscow payout maturity |
| AC-partner-cabinet-fixes-7 | tests/integration/partner-cabinet-fixes.test.ts | AC7 lossless keyset visits 205 equal-time ids once and hostile foreign cursors stay scoped |
| AC-partner-cabinet-fixes-8 | tests/integration/partner-cabinet-fixes.test.ts | AC8 account partner survives late code new session and canceled expired refund return |
| AC-partner-cabinet-fixes-9 | tests/integration/partner-cabinet-fixes.test.ts | AC9 first none and reviewed payment freeze decision without inventing accrual |
| AC-partner-cabinet-fixes-10 | tests/integration/partner-cabinet-fixes.test.ts | AC10 concurrent verified payments dedup before extension and first decision rollback |

Дополнительно AC9: unknown fee/zero net; AC10: self/unresolved, app role immutable permissions,
retryable inactive account, money progress под удерживаемым auth/erasure global budget lock и
параллельные перекрёстные партнёрские оплаты с notification account FK. NO KEY UPDATE выбран
вместо полного FOR UPDATE: одинаковые money writers сериализуются, auth/erasure остаются
конфликтующими, FK KEY SHARE чужого уведомления совместим и не создаёт A/B deadlock.
`tests/integration/partner-cabinet-migration.test.ts`: реальный SQL019 на изолированной synthetic
pre-migration схеме, unique/unknown/conflicting/unpaid history, неизменные ledger/events и один marker
из двух старых installs. Схема создаётся внутри транзакции и полностью откатывается.
`tests/unit/partner/earnings-cursor.test.ts`: canonical microseconds, hostile JSON/даты/limit и unsafe sums.

## Фактические проверки

| Проверка | Результат и граница |
|---|---|
| Новые integration/concurrency + migration | PASS17 на настоящем отдельном allowlisted PostgreSQL n4_test; без production БД |
| Relevant existing PG regressions | 73 случая: money/cabinet/notifications/payout details/partner/quota ownership/concurrent apply/activation/webhook. Два старых digest() теста сначала не выполнились из-за отсутствующего pgcrypto fixture; после добавления extension только в тестовую БД повтор PASS |
| Relevant unit + existing guards | PASS45, включая source ownership и webhook verification guards, commission formulas, request parsing и новый cursor |
| TypeScript / ESLint | PASS Node22; root package/lock/config не менялись |
| Build | PASS всех workspaces; web повторно собран после последнего изменения UI; API собран после финального cursor/error handling |
| Browser | PASS1280×900 и390×844: own/blocked links, real clipboard success, injected browser API denial + manual selection, 205 rows без дубликатов, full total, no horizontal overflow, delayed A response after B switch discarded; actual /r даёт один новый referral_visit |
| Env wiring | PASS статического wiring по docker compose config с явно synthetic значениями; реальные deployment secrets/settings не читались. Без env первоначальный guard вернул2/не выполнен, не pass |
| Документные gates | Exact traceability, current report revision/AC scenarios и реальные test path/title completion rows; OpenSpec strict данной заявки |

Browser runner — `tests/browser/partner-cabinet-fixes.mjs`: production-mode Next только на собственном
127.0.0.1 ephemeral port; реальный source Fastify API и тестовая PG через transport interception.
Транспорт не подменяет responses fixtures; foreign network/resources blocked. Own PID закрывается в
finally. Это локальная QA, не live E2E развёрнутого стенда. Начальный dev-mode запуск упёрся в CSP
unsafe-eval; политика не ослаблялась, QA переключена на production build. Screenshot/results переданы
координатору в приватных артефактах запуска, содержат только synthetic fixtures.

## Испытание регрессий мутациями

На реальном PostgreSQL, каждый mutated source восстановлен в finally:

| Дефект | Красный | Восстановленный |
|---|---|---|
| Ограничить денежный SUM последними200 | AC6 exit1 | AC6 exit0 |
| Разрешить повторное install при существующем marker | AC4 exit1 | AC4 exit0 |
| Начислять по сегодняшней attribution вместо account lock | AC8 exit1 | AC8 exit0 |
| Убрать own partner scope из history SELECT | AC7 exit1 | AC7 exit0 |
| Полный account FOR UPDATE создаёт cross-partner notification FK цикл | Crossed-partner exit1 | NO KEY UPDATE exit0 |

Первый цикл выявил mismatch порядка ключей strict cursor encoder/decoder в restored AC7; encoder
исправлен на канонический порядок, затем первые четыре red/green пары повторены успешно. Пятая пара отдельно доказала FK lock correction. Failed attempt
не считается green. Новые regex/source guards не вводились; тесты проверяют фактическое поведение.

## Доставка, откат и оставшаяся граница

Миграция019 должна коммититься до новых writers. Сохранять snapshots/ledger, не удалять новые tables,
markers и account decisions при rollback. Старый accrue writer снова открывает исходный дефект:
возврат к нему без защиты недопустим. При аварийном откате денежный webhook должен временно
fail-closed503 ДО BEGIN/write (provider повторит доставку), пока исправляется совместимый writer;
выполнение такого operational шага вне этой авторской единицы. Не включать реальные платежи/выплаты.

Далее: независимое spec-bound code/security review → исправления найденного → интеграция root →
разрешённая проверка стенда и operational release. Без этого результат не объявляется production-ready.
Историческая неизвестная атрибуция остаётся неизвестной, legacy_unresolved не разрешается автоматически;
отдельный reconciliation процесс/owner operations этим изменением не создаются.

## Исправление P2 независимого review — период при возвращении в кабинет

На `29f7e63` независимый reviewer доказал: выбран day, действительное значение20; focus refresh
запрашивал week и показывал30 под выделенным day. Исправлен только UI: выбранное окно хранится
в синхронном ref, refresh после await использует его актуальное значение. Dashboard success/error
принимаются только при совпадении actor generation, последнего request sequence и выбранного окна;
это закрывает также day→all и all→day→all с поздними ответами. Backend/миграция/ledger не менялись.

`tests/browser/partner-cabinet-period.mjs` на реальном source API/тестовой PG и production web artifact:
до исправления actual window=week вместо day → exit1. После: desktop1280/mobile390 PASS для
 day20/all40 через blur/focus, all40 через storage/visibility, задержанного day20 против all40,
старого all40 против нового all45 после day/all переключения и старого A45 против B2.
Typecheck/lint, пять affected cabinet-request unit cases и web build PASS. Accepted17 PG backend
cases и весь прежний73-case regression для этого UI-only исправления не повторялись.
Авторский targeted результат не заменяет свежий независимый повтор P2 и итоговую приёмку root.
