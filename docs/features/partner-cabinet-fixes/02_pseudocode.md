# Алгоритмы и контракты

Role map: specification=01_specification.md; pseudocode=02_pseudocode.md;
architecture=03_architecture.md; refinement=04_refinement.md; completion=05_completion.md.

## Data Structures

Существующие partner, partner_code, growth_event, commission_entry, payment, subscription имеют
id: UUID и created_at: Timestamp. Новый `partner_first_paid_attribution`: account_id UUID PK/FK,
partner_id UUID nullable, first_payment_id UUID nullable FK, decision fixed|none|legacy_unresolved,
origin first_success|legacy_fixed|legacy_unresolved, created_at Timestamp. CHECK: fixed iff partner_id
не null; none/legacy_unresolved требуют null. Уникальность account_id — решение существует даже при none.
`session_install_event`: device_session_id UUID PK/FK, created_at Timestamp.
`cursor v1`: after={created_at: lossless DB timestamp,id:UUID}, anchor={created_at,id}; нет actor/PII.

## Core Algorithms

### Algorithm: Собственные ссылки

REQUIREMENT: `FR-partner-cabinet-fixes-1`
REQUIREMENT: `NFR-partner-cabinet-fixes-1`
REQUIREMENT: `AC-partner-cabinet-fixes-1`
REQUIREMENT: `AC-partner-cabinet-fixes-2`

REALISES: SC-US-001-1, SC-US-001-2
INPUT: серверная сессия, APP_ORIGIN. OUTPUT: только собственные коды/ссылки.
STEPS:
1. requireSession; account absent → RETURN 401; partner by account absent → RETURN 403.
2. SELECT коды WHERE partner_id=resolved ORDER BY created_at,id; ни query code, ни Host не участвуют.
3. Собрать URL через проверенный обязательный APP_ORIGIN + `/r/` + encodeURIComponent(code).
4. RETURN no-store список {code,status,referral_url}; пустой список допустим, GET ничего не создаёт.
5. UI показывает readOnly ссылку/status, button только active; await clipboard, успех лишь при resolve;
   catch → ручное выделение/понятный статус. Смена/выход очищает state и отменяет stale fetch.
COMPLEXITY: O(число собственных кодов).

### Algorithm: Будущая воронка

REQUIREMENT: `FR-partner-cabinet-fixes-2`
REQUIREMENT: `AC-partner-cabinet-fixes-3`
REQUIREMENT: `AC-partner-cabinet-fixes-4`
REQUIREMENT: `AC-partner-cabinet-fixes-5`

REALISES: SC-US-002-1, SC-US-002-2, SC-US-002-3
INPUT: источник применения, сессия, enqueue; OUTPUT: факты событий и агрегаты.
STEPS:
1. В существующей codeLock → sessionLock транзакции applyPartnerCode: только после applied и
   source=deeplink INSERT referral_visit с тем же code_id. Conflict/rejected/explicit → без события.
2. В enqueue transaction, после успешного quota/recognition INSERT, выбрать допустимую pending/
   activated атрибуцию СВОЕЙ session. INSERT install с code_id или null ON CONFLICT DO NOTHING.
   Durable таблица session_install_event(device_session_id PK,created_at) с backfill DISTINCT
   существующих install служит резервированием; новая резервация и growth insert в одной транзакции.
   Это backfill dedup-marker, не новое историческое событие. Исторические дубли не удаляются.
3. Rollback enqueue откатывает marker/event/quota/recognition вместе. Retry не создаёт marker повторно.
4. Оставить activation в recordResult transaction. Share/card_view: не переписывать существующие события;
   для новых helper не выбирает rejected attribution. Код события — снимок, не JOIN на текущий код.
5. Dashboard: отдельный count(referral_visit), существующие card_view/install/activation/share счётчики;
   фильтр только собственные code ids и rolling window 24h/7d/all. no_data включает новый счётчик.
6. link_conversion=installs/referral_visits, insufficient_data=[denominator,30] при denominator<30;
   legacy transitions/conv не менять. UI подписывает referral/карточки/первый скан отдельно и оговаривает
   историческую неполноту без придуманного начала полной аналитики для всех старых сессий.
COMPLEXITY: событие O(1); dashboard — индексный агрегат по событиям партнёра.

### Algorithm: Полные деньги и keyset-история

REQUIREMENT: `FR-partner-cabinet-fixes-3`
REQUIREMENT: `NFR-partner-cabinet-fixes-2`
REQUIREMENT: `AC-partner-cabinet-fixes-6`
REQUIREMENT: `AC-partner-cabinet-fixes-7`

REALISES: SC-US-003-1, SC-US-003-2
INPUT: сессия, limit?, cursor?, server now. OUTPUT: earnings с полными итогами и страницей.
STEPS:
1. Авторизовать как в первом алгоритме; validate limit как единственный decimal integer 1..100;
   cursor ≤512 bytes, strict v1 shape, canonical base64url, UUID/timestamps/tuple after≤anchor;
   ошибка → RETURN 422. Cursor не является разрешением и не содержит partner_id.
2. BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; зафиксировать server now, nextPayoutDate(now).
3. SELECT агрегаты commission_entry WHERE partner_id=$owned: SUM accrual, SUM clawback,
   -SUM payout, SUM all; due=SUM CASE amount<0 OR available_at<=payoutDate THEN amount ELSE 0;
   deferred=balance-due. COALESCE пустой агрегат в 0; validate JS safe integer для каждой суммы.
4. SELECT id,kind,amount,available_at,created_at WHERE partner_id=$owned AND tuple<=anchor
   AND tuple<after ORDER BY created_at DESC,id DESC LIMIT limit+1. Без cursor anchor=верхняя строка
   этого snapshot; возвращать первые limit, по лишней строке определить next_cursor.
5. Cursor берёт created_at из SQL в точности микросекунд, без потери в JS Date; COMMIT.
   Клиент форматирует money, append записей по id, refresh начинает заново. Итоги последнего ответа
   заменяют прежние; append не складывает их. Смена пользователя/ошибка доступа очищает state.
6. RETURN no-store. Переход между страницами не является долгоживущим DB snapshot; поздние commits
   со старым timestamp могут появиться на следующих страницах. UI не обещает замороженную выписку.
COMPLEXITY: агрегаты O(ledger в БД), страница O(limit) памяти Node + индексный поиск.

### Algorithm: Неизменяемое решение первой оплаты

REQUIREMENT: `FR-partner-cabinet-fixes-4`
REQUIREMENT: `NFR-partner-cabinet-fixes-3`
REQUIREMENT: `AC-partner-cabinet-fixes-8`
REQUIREMENT: `AC-partner-cabinet-fixes-9`
REQUIREMENT: `AC-partner-cabinet-fixes-10`

REALISES: SC-US-004-1, SC-US-004-2, SC-US-004-3
INPUT: verified provider success + payment intent/account. OUTPUT: payment и decision, допустимый accrual.
STEPS:
1. Сохранить существующий order: источник/перезапрос provider вне транзакции до dedup/write.
2. BEGIN; определить intent account; lock account FOR NO KEY UPDATE, проверить допустимое состояние аккаунта.
   Этот режим сериализует money writers и конфликтует с auth/erasure FOR UPDATE, но совместим
   с FK KEY SHARE чужого account у notification; полный FOR UPDATE создавал бы A/B цикл.
   Затем existing payment idempotency, subscription upsert, payment insert; duplicate → без продления
   и без нового решения/начисления. Не брать account lock после subscription row-lock в других путях.
3. SELECT decision по account. IF отсутствует: выбрать earliest activated candidate created_at,id
   связанной session, проверить self-referral. Нет допустимого → none; есть → fixed(partner).
   INSERT decision ON CONFLICT DO NOTHING, перечитать авторитетную строку. Ее first_payment_id —
   текущий уникальный payment. При self первый candidate отвергнуть; не подменять вторым партнёром.
4. Если decision=legacy_unresolved → только payment/needs_review, без новых автоначислений;
   существующий ненулевой subscription lock не перезаписывать, конфликт сигнализировать безопасным кодом.
   IF fixed → установить NULL commission_partner_id новой subscription из decision; существующее
   несовпадающее значение → fail-closed для нового accrual, ledger не править. IF none → не начислять.
5. needs_review/unknown fee/неположительный net → RETURN без начисления, решение остаётся.
   Иначе повторить self-check, использовать существующие net/rate/holdDays и INSERT accrual
   ON CONFLICT DO NOTHING. Payment, decision и ledger коммитятся вместе. Никакой доставки наружу в тестах.
6. Миграция до traffic: marker DISTINCT install; для каждого legacy account с payment или non-null
   subscription lock собрать DISTINCT ненулевые locks. Один → fixed/legacy_fixed с сохранением значения;
   несколько или ни одного при наличии оплаты → legacy_unresolved. Никогда не выбирать текущую
   attribution для старой оплаты. Отчёт только counts проблем, без account/контактов в public docs.
   Неоплаченные аккаунты без lock остаются без решения до первой будущей оплаты.
7. Отдельно воспроизвести account erasure: дополнительная таблица не содержит фото/контактов,
   account FK CASCADE совместим с физическим удалением, при текущем erased tombstone закрыт доступ;
   это не изменение действующей retention политики финансового ledger.
COMPLEXITY: first success O(сессии аккаунта), последующие O(1); backfill O(legacy subscriptions/payments).

## API Contracts

Cookie n4_session либо существующий Authorization Bearer; никаких новых способов входа.
`GET /api/v1/partner/earnings?limit=50&cursor=...`: envelope data с существующими денежными
полями + referral_links[{code,status,referral_url}] + entries[{id,...}] + next_cursor:string|null.
`GET /api/v1/partner/dashboard?window=day|week|all`: прежние поля + referral_visits:number,
link_conversion:DashboardMetric; без code и денег. Обновить shared/client types и строгие guards.
Ошибки: 401 unauthenticated, 403 not_partner, 422 invalid_limit/invalid_cursor/invalid_window,
503 dependency_unavailable; небезопасные числа не уходят в успешный ответ. Private no-store.
Новые публичные write endpoints не вводятся; код события определяется только серверной логикой.

## State Transitions

```mermaid
stateDiagram-v2
  [*] --> absent
  absent --> fixed: first verified success with eligible partner
  absent --> none: first verified success without eligible partner
  absent --> legacy_unresolved: historical evidence incomplete/conflicting
  fixed --> fixed: renewal or new subscription
  none --> none: late attribution or renewal
  legacy_unresolved --> legacy_unresolved: no automatic repair
```

## Error Handling Strategy

Некорректный запрос → 422; зависимость/unsafe integer → ошибочный ответ без частичных сумм.
Дубликат события/marker — штатный no-op. Ошибка денежной транзакции → полный rollback.
Платёж на review сохраняется, но commission не создаётся. Историческая неопределённость не скрывается
под none и не разрешается по сегодняшнему коду. Existing best-effort share/card метрики не становятся
блокирующей зависимостью просмотра; их потеря не восполняется вымышленным событием.

## Scenario Coverage

Scenarios in 01_specification.md: 10 · claimed by an algorithm: 10.

Not claimed by any algorithm: none.

Claimed by an algorithm but absent from Specification.md: none.
