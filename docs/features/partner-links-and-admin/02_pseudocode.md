# Восстановленная трассировка исторической фичи

Дата восстановления: 09.12.2026. Состояние исходников: a697827.
Это документирование существующих алгоритмов по исходным требованиям и квитанции `05_completion.md`.
PLAN/VALIDATE не объявляются пройденными задним числом; старые измерения не переизмерялись.
`REQUIREMENT` означает семантическую связь, а не успешное выполнение теста или внешнего вызова.
Прежние идентификаторы сохранены в `01_specification.md`, каталог связывает их с ключами пакета.

### Algorithm: ApplyReferralLink

REQUIREMENT: `FR-partner-links-and-admin-1`
REQUIREMENT: `FR-partner-links-and-admin-2`

Источник: `apps/web/app/r/[code]/page.tsx`, `apps/web/app/partner/apply-code-request.ts`, `apps/api/src/routes/codes.ts`.

1. При открытии /r/{code} получить сессию и один раз запустить применение кода; ожидание отобразить до результата.
2. Передать code и source=deeplink в POST /api/v1/codes/apply. Слабый источник передать неизменным в applyPartnerCode.
3. ApplyPartnerCode сохраняет правило ADR-008: слабый код не вытесняет уже закреплённый слабый или явный.
4. Вернуть исход компоненту, затем предоставить продолжение в приложении.

### Algorithm: ApplyExplicitPromoCode

REQUIREMENT: `FR-partner-links-and-admin-3`

Источник: `apps/web/app/pro/promo-code.tsx`, `apps/api/src/routes/codes.ts`, `apps/api/src/partner/apply-partner-code.ts`.

1. Получить введённый код из формы /pro и отправить source=explicit.
2. Сервер признаёт только deeplink слабым; отсутствие/иное значение трактует как explicit.
3. Передать явный источник в существующее правило explicit > deeplink/cookie; уже явную атрибуцию не перезаписывать.

### Algorithm: PresentApplyOutcome

REQUIREMENT: `FR-partner-links-and-admin-4`
REQUIREMENT: `FR-partner-links-and-admin-5`
REQUIREMENT: `FR-partner-links-and-admin-6`

Источник: `apps/api/src/routes/codes.ts` (applyOutcomeToEnvelope), `apps/web/app/r/[code]/page.tsx`.

1. Applied возвращает200. Conflict возвращает409 с details.same_code, равным сравнению сохранённого и присланного кода.
2. Invalid даёт422, rejected даёт403 с ограниченным reason. Не включать сохранённый чужой код в тело.
3. Клиент различает успех, повтор собственного кода, конфликт другого кода и невалидный/отклонённый исход;
   транспортный сбой отображает отдельно. Состояния ожидания и отказа не оставляют экран пустым.

### Algorithm: NormalizePartnerCode

REQUIREMENT: `FR-partner-links-and-admin-8`

Источник: `apps/api/src/partner/apply-partner-code.ts`, `apps/api/src/routes/admin-partners.ts`.

1. Обрезать пробелы, привести код к верхнему регистру.
2. Проверить ^[A-Z0-9]{4,12}$; невалидный код отклонить до атрибуции/создания сущностей.
3. Применение нормализованного ключа и уникальный индекс используют одно каноническое значение.

### Algorithm: CreatePartnerAsOwner

REQUIREMENT: `FR-partner-links-and-admin-7`
REQUIREMENT: `FR-partner-links-and-admin-9`

Источник: `apps/api/src/routes/admin-partners.ts`, `apps/api/src/routes/admin.ts`.

1. Вызвать requireOwner ДО работы с телом создания; постороннему вернуть404.
2. Проверить display_name/contact, code и необязательную целую ставку0…10000; отсутствие ставки означает5000.
3. Одной транзакцией INSERT partner, затем INSERT partner_code. Конфликт кода бросает CodeTakenError,
   откатывая обе записи, и преобразуется в409.
4. Только после COMMIT вернуть партнёра и его код кабинету владельца.
