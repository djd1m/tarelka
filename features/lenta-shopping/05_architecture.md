# Архитектура и замороженный контракт

Browser → same-origin Fastify → owned recognition/session → ephemeral draft/quote →
фиксированный Lenta MCP. Расчёт USDA и recognizer не участвуют. Фото не передаётся.

Последний owned-scan read и проверка revision/quote expiry/creating выполняются
ПОСЛЕ всех product-details await и непосредственно перед dispatch cart create,
без другого внешнего ожидания между проверкой и отправкой.

Выпуск включает factual sync privacy/offer JSON + DOCX: адрес и выбранные названия
для shopping передаются Ленте по явному действию. HTML/JSON/DOCX сверяются целиком
и по SHA-256, согласие дневника не меняется. Никаких обещаний покупки/фиксированной цены.

## Shared contracts (packages/shared/src/shopping/lenta-types.ts)

LentaHub: {alias_id:number,name:string,address:string,format:string,distance:number|null}.
LentaProduct: {id:number,name:string,url:string,price:number,price_regular:number|null,
price_type:'regular'|'card'|'promo',stock:number,package_label:string,is_weight:boolean,
weight_grams:number|null,sale_limit:{min:number,max:number,step:number}}.
LentaSourceItem: {index:number,label:string,mass_g:number}.
LentaStoresResponse: {draft_id:string,expires_at:string,items:LentaSourceItem[],stores:LentaHub[]}.
LentaQuoteResponse: {quote_id:string,expires_at:string,store:LentaHub,
lines:{index:number,label:string,mass_g:number,products:LentaProduct[],unavailable:boolean}[]}.
LentaCartSelection: {item_index:number,product_id:number,quantity:number}.
LentaCartResponse: {url:string,status:'created'|'existing'}.

Gateway (apps/api/src/shopping/lenta-mcp.ts exports LentaGateway):
resolveStores(address,signal?) → Promise<LentaHub[]>;
searchProducts(query,storeId,signal?) → Promise<LentaProduct[]> (search + details, top3);
getProduct(productId,storeId,signal?) → Promise<LentaProduct>;
createCartLink(items:{id:number,quantity:number}[],signal?) → Promise<string>.
Factory createLentaMcpClient({fetchImpl?}={}). Failure LentaUpstreamError с безопасным сообщением.

## HTTP

- POST /api/v1/scans/:id/lenta/stores
  {address:string,selected_indices:number[],transfer_confirmed:true}
  → standard ok(LentaStoresResponse). Сохраняет selected indices + revision + allowed hubs,
  но не адрес. Только super/hyper/econom/mm/dy, не zoo/alco.
- POST /api/v1/scans/:id/lenta/products
  {draft_id:string,store_id:number} → ok(LentaQuoteResponse).
  store_id только alias_id из draft; выдаёт НОВЫЙ immutable quote_id.
- POST /api/v1/scans/:id/lenta/cart-link
  {quote_id:string,operation_id:UUID,confirmed:true,items:LentaCartSelection[],skipped_indices:number[]}
  → ok(LentaCartResponse). partition selected_indices = unique item_index + explicit skipped.

Коды: 401 unauthenticated, 404 not_found, 409 not_done/stale_draft/quote_changed/
in_progress/outcome_unknown, 422 invalid_request/invalid_quantity, 503 lenta_unavailable,
429 shopping_busy. Ошибки содержат безопасное русское error.message.
Сервер создаёт gateway/ShoppingService один раз. ServerDeps.lenta?:LentaGateway для тестов.
Draft TTL15min, max3 draft/session, max1000 entries globally, ограничение нового подбора
на сессию 5 секунд. In-process state и ограничения не обещаются для нескольких реплик.

## UI

Существующий ScanResultActions расширяется onOrder. Primary «в дневник» — одна строка;
под ней «поделиться» и «заказать» в равных колонках. После заказа открывается встроенный
мобильный LentaOrderPanel (новый компонент) с шагами stores/products/review/link. Локальным
состоянием открытия управляет ScanResultScreen, существующий динамический page.tsx
не требует изменений. scan_id и текущие items уже доступны в props.
Никаких запросов автоматически при открытии экрана. Отправка stores — явное согласие
передать введённый адрес и выбранные названия для shopping. При изменении адреса, списка,
магазина или scan.items UI сбрасывает quote/URL. Никаких window.open после await;
успех даёт обычную ссылку target=_blank rel=noopener noreferrer и копирование.
Перед create видны выбранные SKU/цены/фасовки/qty, пропуски и публичность ссылки;
Лента уточнит адрес, наличие и итоговую стоимость. Пользователь выбирает товары сам.
