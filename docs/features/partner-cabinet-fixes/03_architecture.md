# Архитектура и решение

## Architecture Overview

Существующий модульный монорепозиторий; новые сервисы не вводятся.

```mermaid
flowchart LR
  C[Кабинет Next.js] --> E[Fastify earnings]
  C --> D[Fastify dashboard]
  R[Ссылка /r] --> A[codes/apply]
  S[enqueue scan] --> PG[(PostgreSQL)]
  A --> PG
  E --> PG
  D --> PG
  W[Verified payments webhook] --> F[First-paid account decision]
  F --> PG
```

## Component Breakdown

| Модуль | Изменение/переиспользование |
|---|---|
| cabinet/page.tsx + cabinet-request.ts | Ссылка/статус/fallback, load more/history refresh, точные подписи и stale-state защита; существующие styles/components |
| routes/earnings.ts | Server ownership, новая query validation, SQL full aggregates и keyset-page в одном read snapshot |
| routes/partner.ts + partner/dashboard-query.ts | Добавочные referral_visits/link_conversion, no-store, прежний 401/403 и own-code scope |
| partner/apply-partner-code.ts | Единственный writer referral_visit после successful deeplink; тот же transaction/lock order |
| routes/scans.ts, существующий withTransaction block | Перенос first-install записи в enqueue transaction с durable marker; блок starts routes/scans.ts:179, без нового сервиса |
| growth/record-growth-event.ts | Сохранение server authority; для будущих событий rejected не даёт кода; без ретроперепривязки |
| routes/payments-webhook.ts + commission/accrue.ts | Account decision до early needs_review, duplicate до subscription extension, account-before-subscription порядок |
| packages/db/migrations/next + packages/db/src | Additive enum referral_visit, install marker, first-paid table и индексы; отдельный reusable helper для транзакции оплаты |
| packages/shared/src/partner-types.ts + кабинетные types | Добавочные показатели; growth schema по-прежнему без code/денег; money только earnings |

Координатор зарезервировал миграцию 019 после email 018; перед записью сверить main.
ADD VALUE referral_visit и DML с этим новым значением не совмещать в одной транзакции:
миграция меняет enum/таблицы и переносит лишь existing install markers/locks; новый тип
используют writers уже после commit мигратора. При необходимости split согласуется координатором.
Схема: session_install_event(device_session_id PK REFERENCES device_session ON DELETE CASCADE,
created_at timestamptz NOT NULL DEFAULT now()). Backfill существующих install создаёт только markers.
Добавить индекс commission_entry(partner_id,created_at DESC,id DESC); существующий
(partner_id,available_at) сохраняется для due. Не удалять старые дубли install/ledger.

Для ясности выбран ОДИН install механизм — durable marker table; частичный unique index на
историческом growth_event не требуется. marker insert winner записывает ровно одно событие.
Параллельные first enqueue не должны ждать codeLock после account/session lock; code и статус
считываются одним SELECT в snapshot enqueue, без получения advisory codeLock в обратном порядке.

## Technology Stack

| Слой | Технология | Основание |
|---|---|---|
| Frontend | Существующие React/Next.js | Переиспользование кабинета, без нового дизайн-фреймворка |
| Backend | Fastify/TypeScript Node 22 | Существующие auth/envelopes/transactions |
| Data | PostgreSQL 16, параметризованный SQL | Суммы, уникальность и блокировки являются данными |
| Cache/Queue/Infrastructure | Существующие; изменений нет | no-store для private API; никаких новых воркеров/интеграций |

## External Dependencies

No external dependencies — this product calls no third-party service.

Это утверждение о НОВОМ функционале данного изменения: он не вводит вызовов третьих сторон.
Существующие provider verification и post-commit notification delivery сохраняются за прежними
адаптерами; их возможности/настройки не меняются. Во всех будущих проверках используются фейки,
без настоящих платежей, выплат, Telegram/email сообщений.

## Threat model и ownership

| Угроза | Граница/защита | Проверка |
|---|---|---|
| B читает A по id/query/cursor | Actor из session; every query WHERE owned partner_id; cursor не auth | AC2/7 API negative |
| Host injection/XSS/SQL | APP_ORIGIN; text/readOnly rendering; strict query и placeholders | AC1/2/7 |
| Дубли/двойной доход | account row lock + PK decision/account + unique accrual/payment; existing webhook dedup до side effect | AC4/10 concurrent PG |
| Поздний код/возвращение | fixed/none отдельно от отсутствующей строки; новая subscription наследует decision | AC8/9 |
| Подделка webhook | Существующая проверка источника + provider re-fetch до любой записи | AC10 provider fake negative |
| Утечка ПДн/общий cache | no-store, минимальные amounts/dates, код только собственной ссылки; без payer identity | AC2/7 + API recursive field assertions |
| Неполные деньги/долг | Полный SQL SUM, отрицательные сразу, maturity inclusive, safe integer | AC6 |
| Backfill выдумывает прошлое | Только существующие locks/marker; legacy_unresolved не none; ledger immutable | AC3/10 |

Новые таблицы не являются способом слить аккаунты/перепривязать ownership. Account erasure и
логин сохраняют действующие блокировки; не меняем model/quota/consent/photo/payout механизмы.
UI использует существующие cabinet tiles/buttons; конкретный reviewable preview ссылки/истории
показывается до runtime изменения, без повторного запроса разрешения на уже порученный фикс.

## Data Architecture

Существующие сущности и FK сохраняются. Новая first-paid decision имеет идентичность account_id,
а не subscription_id; nullable partner_id означает none только при decision=none, не отсутствие
решения. Перечисления/поля соответствуют логической модели 02_pseudocode.md; UUID и timestamptz
используют существующие типы БД. Дополнительные FK не содержат payer identity в partner API.
Перенос legacy lock не создаёт commission_entry; install markers не создают growth_event.

## Reconciliation with Pseudocode

Расхождений с `02_pseudocode.md` не найдено. Сверены сущности: partner, partner_code, growth_event,
commission_entry, payment, subscription, partner_first_paid_attribution, session_install_event,
cursor v1. Алгоритмы: Собственные ссылки, Будущая воронка, Полные деньги и keyset-история,
Неизменяемое решение первой оплаты. fixed/none/legacy_unresolved и origin совпадают; PK account,
FK payment/partner, lossless cursor timestamp и server-ownership одинаковы в обоих документах.
Частичный install index отвергнут в пользу marker PK, чтобы не удалять существующие дубли.

## Scalability Considerations

Нет внешних вызовов на read пути. SQL aggregate использует partner scope и не переносит ledger
в Node; отдельный composite index обслуживает page. Account lock сериализует только один аккаунт,
не весь webhook traffic; provider network до lock. Численный latency SLO этим планом не заявлен.

## Уточнение account lock после проверки реальных FK

Money writer берёт account FOR NO KEY UPDATE до subscription/payment locks. Порядок прежний,
режим уточнён по фактическому `notification.account_id` FK: два аккаунта могут одновременно
оплатить по кодам друг друга, и notification INSERT потребует KEY SHARE второго account.
Полный FOR UPDATE давал бы A/B цикл; NO KEY UPDATE совместим с FK KEY SHARE, сериализует
одинаковые money writers и остаётся несовместим с auth/erasure FOR UPDATE. Это не ослабление
first-paid uniqueness и не изменение frozen specification; алгоритм 02 уточнён одновременно.
Подтверждение — фактический concurrent PG crossed-partner тест и red/green мутация режима.
