# Дизайн ограниченного исправления

Основание: audit и SPARC `docs/features/partner-cabinet-fixes/` на `8080cd3`.
Существующие кабинеты, auth, net ledger и приглашения переиспользуются; новых сервисов нет.

## Decisions

1. `earnings` отдаёт referral_links только собственного партнёра; growth dashboard сохраняет
   запрет кода/денежных полей. APP_ORIGIN обязателен; Host не источник ссылки.
2. Новый referral_visit — успешный deeplink apply в той же транзакции, без ретро-заполнения;
   transitions остаётся card_view для совместимости, новый referral_visits/link_conversion имеет
   точную подпись. Install — first enqueue session; durable marker с backfill только markers.
3. Все денежные итоги — full ledger SUM; страница bounded 50/100, keyset created_at,id с lossless
   timestamp. Snapshot ограничен одним запросом; cursor не auth и не долгоживущая DB snapshot.
4. Новый account PK decision fixed|none|legacy_unresolved; первый processed verified success
   фиксирует текущую activated атрибуцию/none даже при held commission. Account lock раньше
   subscription/payment; duplicate до продления. Legacy unique known lock переносится, конфликт/
   отсутствие доказательства при prior payment не решается текущей attribution. Ledger неизменен.

## Risks and verification

PG races, canceled/expired/new subscription, null-first-paid, replay/rollback, historical migration,
>200 entries и чужие cursors имеют отдельные SC и negative tests. Переиспользуется Clipmkr link
status/copy pattern; его SKU/cookie/экономика не копируются. Secrets/PII не включаются в ответы,
логи, курсоры или публичные артефакты. Подробные алгоритмы, threat model и тест-матрица — SPARC.

## Delivery

Сначала reviewable UI preview, затем additive migration/helpers, writers, API/UI и тесты.
Independent runtime review и safe rollback нужны до deployment. Заявка не утверждает runtime
готовность; реальные provider/sender операции исключены. Root manifests/index/roadmap меняет owner.
