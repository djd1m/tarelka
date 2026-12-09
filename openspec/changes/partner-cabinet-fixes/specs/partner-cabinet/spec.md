# Кабинет партнёра

## Purpose

Устранить доказанные расхождения собственного referral пути, будущих метрик, полного денежного
ledger и account-wide first-paid lock. Канонические идентификаторы — в SPARC specification.

## ADDED Requirements

### Requirement: FR-partner-cabinet-fixes-1 Собственные ссылки

Кабинет SHALL получать существующие коды и APP_ORIGIN-ссылки только собственного партнёра,
показывать active/blocked/none и поддерживать копирование с ручным fallback; GET не создаёт код.

#### Scenario: SC-US-001-1 Ссылка и clipboard

- **GIVEN** партнёр с active, blocked или без кода
- **WHEN** открывает кабинет и копирует active ссылку
- **THEN** видит точный собственный адрес и статус, а отказ clipboard предлагает ручное выделение

#### Scenario: SC-US-001-2 Владение и hostile input

- **GIVEN** аноним, не-партнёр либо B с чужим id A и hostile Host/query
- **WHEN** запрашивает кабинет
- **THEN** получает 401/403 по роли либо только B; чужие данные и исполняемый контент не раскрываются

### Requirement: FR-partner-cabinet-fixes-2 Достоверные будущие события

Сервер SHALL писать referral_visit только при успешном deeplink apply и install один раз на
первый enqueue сессии с её серверной атрибуцией. Старые события SHALL NOT дописываться или
перепривязываться; legacy transitions/conv и новые referral_visits/link_conversion различаются.

#### Scenario: SC-US-002-1 Применение deeplink

- **GIVEN** accepted deeplink, explicit, error, rejected и concurrent retry
- **WHEN** транзакция завершается
- **THEN** только successful deeplink создаёт один referral_visit с правильным кодом

#### Scenario: SC-US-002-2 Первый скан

- **GIVEN** pending/activated A, rejected либо отсутствующая атрибуция
- **WHEN** первые enqueue выполняются параллельно либо откатываются
- **THEN** успешная сессия имеет один marker и install с A либо null; rollback не оставляет события

#### Scenario: SC-US-002-3 Метрики и история

- **GIVEN** новые события, смена кода и rolling day/week/all
- **WHEN** кабинет читает воронку
- **THEN** используются snapshot code ids, порог знаменателя 30, точные подписи и оговорка прошлой неполноты

### Requirement: FR-partner-cabinet-fixes-3 Полные суммы и страницы

Earnings SHALL агрегировать весь собственный ledger независимо от bounded keyset страницы.
Default limit SHALL быть 50, maximum 100; невалидный/длиннее 512 bytes cursor SHALL давать 422.
Итоги/страница одного запроса SHALL быть согласованы snapshot и безопасны по целым копейкам.

#### Scenario: SC-US-003-1 Ledger больше 200

- **GIVEN** >200 entries с прежними payout/clawback, maturity boundary и отрицательным балансом
- **WHEN** запрошена любая страница
- **THEN** все итоги совпадают с независимой суммой всего ledger и действующим календарём

#### Scenario: SC-US-003-2 Пагинация и изоляция

- **GIVEN** 205 записей с equal timestamps и malformed/foreign cursors
- **WHEN** история читается до конца
- **THEN** исходные id встречаются ровно раз, last next_cursor=null, ≤100 записей, плохой ввод 422, чужие записи не видны

### Requirement: FR-partner-cabinet-fixes-4 Решение первой оплаты

Verified success SHALL фиксировать account-wide fixed partner либо none независимо от новой
subscription; повторные/поздние события SHALL NOT заменять решение. Legacy известный lock SHALL
сохраняться, недоказуемый/конфликтующий SHALL становиться legacy_unresolved без новых автоматических
начислений. Ставка/net/hold, self-check, append-only ledger и payment idempotency SHALL сохраняться.

#### Scenario: SC-US-004-1 Возвращение клиента

- **GIVEN** A закреплён первой оплатой, позднее B и canceled/expired/refund
- **WHEN** новая подписка оплачена на том же аккаунте
- **THEN** допустимая комиссия сохраняет A, старый ledger не меняется

#### Scenario: SC-US-004-2 None и review

- **GIVEN** первая confirmed success без activated attribution либо с needs_review/unknown fee
- **WHEN** позднее применён другой код
- **THEN** none неизменен, review не создаёт commission, ранее выбранный допустимый партнёр не заменяется

#### Scenario: SC-US-004-3 Конкурентность и legacy

- **GIVEN** concurrent/replayed verified payments, self-referral и неоднозначная legacy история
- **WHEN** выполняются migration/payment transactions
- **THEN** один account decision, ≤1 accrual на payment, rollback целостен, self не начисляется, ledger неизменен и прошлое не выдумывается
