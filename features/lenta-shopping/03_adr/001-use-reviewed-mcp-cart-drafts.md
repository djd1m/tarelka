# ADR-001: Использовать проверенные серверные черновики для корзины MCP

## Status

Accepted — запрос владельца на CJM и реализацию, автономный M-процесс.

## Context

Результат скана содержит названия и оценку массы, а магазин продаёт конкретные SKU
с фасовками и ограничениями. Повторять ошибку «похожее слово = тот же продукт» нельзя.
MCP Ленты доступен без профиля: resolve/search/details/cart-link. Ссылка не фиксирует
магазин, адрес и цену; она открывает отдельный экран с предложением добавить товары.

## Drivers

Владение сканом, явная передача shopping-данных, правильные единицы количества,
устойчивость к дублям и неизвестному исходу внешней операции.

## Options

1. Браузер напрямую вызывает MCP и доверяет своим IDs/количествам: отвергнуто,
   нет серверной проверки владельца и ограничений, внешние ответы не проверяются.
2. LLM автоматически выбирает похожие товары и формирует корзину: отвергнуто,
   добавляет стоимость, неопределённые замены и не обеспечивает проверку stock/quantity.
3. Серверный MCP-адаптер, временные immutable draft/quote и подтверждение SKU: выбрано.

## Decision

API проверяет сессию/владение/активность аккаунта. Из текущих persisted items
создаются названия, выбранные индексы и revision SHA-256. Адрес живёт только во время
resolve. В bounded Map одного API процесса хранятся opaque draft и immutable quote
с TTL 15 минут, без адреса, фото, email, Telegram и нутриентов.
Quote содержит store aliasId, проверенные details для максимум трёх предложений на
позицию, максимум 12 позиций, параллелизм 3 и общий deadline 30 секунд.

Browser выбирает только выданные в quote SKU и положительные целые кванты.
Весь выбранный список должен быть покрыт выбранными SKU или явно пропущенными
индексами. Перед внешней записью повторно проверяются владелец, revision, details,
цены, фасовки и суммарный остаток/лимиты дублирующихся SKU. На quote атомарно
устанавливается creating, затем completed или uncertain; повтор не создаёт вторую
ссылку. Timeout/error после отправки create не повторяется автоматически.

После ВСЕХ await product-details, непосредственно перед dispatch create, заново
читается owned scan и сравнивается revision; одновременно перепроверяются expiry
и creating state quote. При изменении — 409 без create. Между этой проверкой и
dispatch нет другого внешнего ожидания. Regression correction-during-details
проверяется в tests/integration/lenta-shopping.test.ts.

Upstream фиксирован https://mcp.lenta.com/mcp, только 4 разрешённых tool names,
JSON-RPC/MCP payload ограничен и проверен. Нет profile/Authorization/произвольных URL.
Ссылка принимается только HTTPS exact lenta.com без credentials/постороннего порта.
API не загружает полученную ссылку.

## Consequences

Черновики пропадают при рестарте, UI предлагает повторить подбор. Exactly-once между
рестартами/репликами не гарантируется: deployment поддерживает один API-процесс.
Ссылка публичная, сведения о товарах доступны знающему ссылку; пользователь видит
это до подтверждения. Оплата и окончательный выбор доставки происходят на lenta.com.

## Confirmation

1. tests/unit/lenta-mcp.test.ts — MCP parsing, allowlist, limits, timeout, exact URL и quantum contract.
2. tests/integration/lenta-shopping.test.ts — чужие скан/черновик, revision, skipped partition, duplicate SKU limits, double create и unknown outcome.
3. tests/unit/lenta-order.test.tsx — CTA/checkout disclosure и render состояний.
