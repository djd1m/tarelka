# Реализованные изменения

Созданы shared shopping contracts, fixed-host MCP adapter, ephemeral draft/quote service,
три owned-scan HTTP routes, мобильная панель адрес → магазин → SKU/qty → review → link,
29 transport, 42 state, 33 UI unit tests и 15 PostgreSQL integration tests.

Изменены API registration, shared exports, secondary result actions/CSS и фактические
privacy/offer JSON/DOCX с документированными заменами и SHA-256. Согласие дневника,
USDA расчёты, recognizer, оплаты и схема БД не менялись.

K1 initial: 17 proposed names free on 179 files; supplemental post-implementation sweep:
all 29 actual modules/exports free against baseline 867e83c. K2 original checker PASS.
OpenSpec artifacts и независимые ideation/QE receipts сохраняют review lineage.
