# Исправить четыре расхождения партнёрского кабинета

## Why

На `8080cd3` партнёр не получает собственную ссылку в кабинете, install теряет атрибуцию,
«переходы» считают просмотры карточек, суммы обрезаны последними 200 entries, а первая оплата
фиксирует партнёра только в одной subscription. Возвращение клиента и поздняя атрибуция нарушают
действующий ADR-012. Доказательства: `docs/features/partner-cabinet-fixes/audit.md`.

## What Changes

- Собственные серверные referral links, статус и копирование в существующем кабинете.
- Prospective referral_visit и атрибутированный unique first-enqueue install; точные подписи.
- Полные SQL денежные итоги и keyset history, private no-store/ownership.
- Account-wide immutable first-paid partner/none, conservative legacy_unresolved migration.

## Impact

Документы: `docs/features/partner-cabinet-fixes/01_specification.md` — точный FR/NFR/AC контракт.
Будущие runtime изменения: API/web/shared/db и реальные PG тесты. Эта заявка — PLAN/VALIDATE;
код пока не изменён. Сохраняются 50% net по умолчанию, индивидуальная ставка, hold/calendar,
account ownership, append-only commissions. Без платежных настроек, реальных платежей/выплат/
сообщений, массового доначисления и выдуманных исторических событий.
