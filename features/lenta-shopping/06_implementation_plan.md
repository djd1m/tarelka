# План реализации Lenta shopping

Inputs read: 01_requirements.md, 03_adr/001-use-reviewed-mcp-cart-drafts.md,
03.5_ideation_report.md, 05_architecture.md; реальные tools/list и MCP probes.

## Goal state

Существующий экран результата и USDA сохранены. Пользователь по явному действию
выбирает продукты/адрес/магазин, проверяет SKU/qty и получает рабочую ссылку Ленты.
Изменяющий upstream вызов не повторяется автоматически; чужие/устаревшие данные
отвергаются. Ключей магазина, хранения адреса, новых моделей и оплаты нет.

## Tasks

- TASK-1 (ADR-001; FR-3, FR-4, FR-6, FR-7, NFR-1): реализовать shared типы и фиксированный MCP transport/adapter. Проверка tests/unit/lenta-mcp.test.ts: JSON/SSE, errors, payload privacy, URL, integer quantum. Зависимостей нет.
- TASK-2 (ADR-001; FR-2, FR-3, FR-5, FR-6, FR-7, FR-8, NFR-1, NFR-2): серверные stores/products/cart-link, session ownership, snapshot revision, TTL/bounds, trusted immutable quote и atomic operation state. Проверки tests/integration/lenta-shopping.test.ts и tests/unit/lenta-shopping.test.ts: stale after details, double create, partition, duplicate IDs, changed quotes, unknown outcome. После TASK-1; independent backend agent.
- TASK-3 (ADR-001; FR-1, FR-3, FR-4, FR-5, FR-6, FR-7, FR-8, NFR-2): mobile LentaOrderPanel, кнопки share/order, три шага выбора и обычная ссылка. tests/unit/lenta-order.test.tsx, проверки старых result/share/diary сценариев. По frozen contract параллельно TASK-1/2; independent frontend agent.
- TASK-4 (ADR-001; FR-4, FR-7): актуализировать фактическое описание privacy/offer в JSON/DOCX, проверить полную паритетность текста/хеша. Не менять согласие дневника. После frozen contracts, параллельно реализации; independent legal/review agent.
- TASK-5 (ADR-001; FR-1, FR-2, FR-3, FR-4, FR-5, FR-6, FR-7, FR-8, NFR-1, NFR-2): независимые security/quality/testability review, named tests выше, full unit/typecheck/lint/build, isolated PostgreSQL integration, реальный MCP smoke и публикация с проверкой HTTPS. После TASK-1..4.

## Dependency order and checkpoints

Design/QCSD → K1/K2 → TASK-1/2/3/4 → TASK-5. Backend и frontend не редактируют
общие manifests/index. Root владеет shared/index, server.ts wiring и deployment.
M checkpoints автономны в пределах явного запроса владельца; gates фиксируются
по фактическим квитанциям. Финальная review-конвергенция должна быть closed.

## Risk mitigation

Только официальные aliasId; не профиль/покупка. После всех details последний
owned-scan read перед create; bounded parallelism и no hidden retries. Данные
порции не являются количеством упаковок. Видимость отсутствующих/пропущенных
позиций, публичности ссылки и возможного изменения магазина/цены в Ленте.
После рестарта черновик недоступен: не обещаем durable exactly-once.

## Verification

K1 использует исходный pure checker dz с recursive source scanner для apps/packages:
CLI самого harness предполагает packages/@dzhechkov и не устанавливается в приложение.
K2 исполняется исходным check-plan-completeness.mjs, без замены проверяющего скрипта.
API/worker/web regression suite и meaningful названные тесты, воспроизводимые probes.

EXPECTED_CODE_TARGETS:
- apps/api/src/shopping/lenta-mcp.ts
- apps/api/src/shopping/lenta-shopping.ts
- apps/api/src/routes/lenta.ts
- apps/api/src/server.ts
- packages/shared/src/shopping/lenta-types.ts
- packages/shared/src/index.ts
- apps/web/app/result/lenta-order.tsx
- apps/web/app/result/result-screen.tsx
- apps/web/app/globals.css
- tests/unit/lenta-mcp.test.ts
- tests/unit/lenta-shopping.test.ts
- tests/unit/lenta-order.test.tsx
- tests/integration/lenta-shopping.test.ts
- apps/web/app/legal/documents/privacy-policy.json
- apps/web/app/legal/documents/public-offer.json
- apps/web/public/legal/privacy-policy.docx
- apps/web/public/legal/public-offer.docx
- docs/legal/revision-2026-12-02.json
- docs/legal/revision-2026-12-02.md
