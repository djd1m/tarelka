# PWA «Тарелки» — исследование и CJM

Статус: **проектирование; production не изменён**. Запрос владельца2026-12-09.

- [Бэклог](../../backlog/pwa-install-and-meal-reminders.md)
- [Product Brief](00_product_brief.md)
- [Проверенные источники и аудит](research.md)
- [CJM и тексты экранов](cjm.md)
- [Проект спецификации](01_specification.md)
- [Алгоритмы](02_pseudocode.md), [архитектурные границы](03_architecture.md)
- [Пограничные случаи](04_refinement.md), [следующие ворота](05_completion.md)

Отдельная команда готовит мокапы. Предложенные время/тихий период/порог остатка не являются
действующими настройками. Права на push не запрашивались; уведомления не отправлялись.
Согласование дизайна и независимая валидация ещё впереди.

## Следующий runtime-контур, 2026-12-09

Авторизован отдельный [runtime PLAN](../pwa-reminders-runtime/README.md). Этот каталог,
замороженная спецификация и design validation сохранены: READY относится к дизайну/CJM.
Новый контракт API/schema/sender/locks находится отдельно и требует независимого VALIDATE
до кода; runtime readiness, native permission и доставка здесь не утверждаются.

## Runtime intent handoff

[Новый runtime CJM handoff](../pwa-reminders-runtime/cjm-runtime-handoff.md) сохраняет исходную
просьбу: OS вопросы об обеде/ужине и optional actual Free остаток по explicit checkbox/preview.
Предыдущий generic-only runtime вариант сужал запрос автором; frozen макеты, этот design CJM и
design validation не переписаны. Fresh independent runtime validation required before code.
