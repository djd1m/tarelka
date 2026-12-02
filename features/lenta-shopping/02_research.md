# Проверенный внешний контракт

02.12.2026 POST initialize (MCP2025-03-26), tools/list, stores_list, resolve_store,
products_search и product_details → HTTP200. Сервер Lenta MCP Server0.0.1,
stateless: address/storeId нужно передавать в catalog calls.
Документация — фактические inputSchema/description tools/list от https://mcp.lenta.com/mcp.

Для публичного адреса магазина Москва/Обручева55А resolve вернул super aliasId1342.
Поиск «сало» дал427418. Details: isWeight=true, weightGrams400, price304 RUB,
stock43, saleLimit min1/max43/step1; legacy stepGrams=1 НЕ означает один грамм.
Кванты корзины положительные целые. Сырые ответы — .runtime/lenta-*-probe.json.

Контрольный cart_link_create с 1 квантом427418 вернул
HTTPS lenta.com/basket/?share_id=<UUID>&utm_source=link. Покупки/списания нет,
это отдельное предложение добавить товары. В inputSchema cart-link НЕТ store/address.
Profile не нужен, не вызывался; секреты Ленты не требуются этим публичным инструментам.
