# Восстановленная трассировка исторической фичи

Дата восстановления: 09.12.2026. Состояние исходников: a697827.
Это документирование существующих алгоритмов по исходным требованиям и квитанции `05_completion.md`.
PLAN/VALIDATE не объявляются пройденными задним числом; старые измерения не переизмерялись.
`REQUIREMENT` означает семантическую связь, а не успешное выполнение теста или внешнего вызова.
Прежние идентификаторы сохранены в `01_specification.md`, каталог связывает их с ключами пакета.

### Algorithm: PersistNotificationWithCommission

REQUIREMENT: `FR-partner-notifications-and-payouts-1`

Источник: `apps/api/src/notifications/notify.ts`, `apps/api/src/routes/payments-webhook.ts`.

1. В обработчике подтверждённого платежа открыть денежную транзакцию после проверки провайдера.
2. Внутри неё записать начисление и notifyPartner тем же client. INSERT … SELECT адресует связанный account партнёра.
3. Если связанного account нет, RETURN null; иначе сохранить id уведомления для последующей доставки.
4. COMMIT фиксирует деньги и уведомление вместе.

### Algorithm: DeliverAfterCommit

REQUIREMENT: `FR-partner-notifications-and-payouts-2`
REQUIREMENT: `FR-partner-notifications-and-payouts-3`
REQUIREMENT: `FR-partner-notifications-and-payouts-4`

Источник: `apps/api/src/notifications/notify.ts`, `apps/api/src/routes/payments-webhook.ts`.

1. После COMMIT вызвать deliverNotification(id). При отсутствующем sender завершить без сетевой попытки.
2. Прочитать адресата. Нет связанного Telegram → записать telegram_not_linked и завершить.
3. Попытаться sendMessage без денежной транзакции; успех записывает delivered_at, отказ — delivery_error и warn.
4. Исключения сетевого отправителя подавляются. Историческое «не бросает НИКОГДА» не доказано:
   ошибка самого SELECT/UPDATE БД может выйти наружу; это ограничение существующего кода, не исправление в этой работе.

### Algorithm: KeepNotificationChannelsExplicit

REQUIREMENT: `FR-partner-notifications-and-payouts-5`

Источник: `apps/api/src/notifications/notify.ts` (TelegramSender), `apps/api/src/routes/notifications.ts`.

1. Сохранённое уведомление читать только для session.accountId; анониму вернуть пустой список.
2. Для внешней доставки использовать только заданный TelegramSender, SMTP-клиента здесь нет.
3. Историческое «почты в продукте нет» относится к каналу уведомлений фичи17.09, а не к более позднему входу по email;
   оно не запрещает существующий email-login и не является новым продуктовым решением.

### Algorithm: ExportOwnedCsv

REQUIREMENT: `FR-partner-notifications-and-payouts-6`
REQUIREMENT: `FR-partner-notifications-and-payouts-7`

Источник: `apps/api/src/export/csv.ts`, `apps/api/src/routes/exports.ts`.

1. Для партнёрской выгрузки разрешить только его account/partner; сводку и реестр разрешить через requireOwner.
2. Отобразить копейки в рубли целочисленным делением с запятой; даты — по Москве.
3. Экранировать кавычки/разделитель/CRLF, соединить ячейки через ;, строки через CRLF, добавить BOM.
4. Вернуть CSV с именем, включающим дату. Не выполнять банковский перевод.

### Algorithm: ValidatePayoutDetails

REQUIREMENT: `FR-partner-notifications-and-payouts-8`
REQUIREMENT: `FR-partner-notifications-and-payouts-9`

Источник: `apps/api/src/payouts/payout-details.ts`, `apps/api/src/routes/payout-details.ts`.

1. Принять только method=sbp|other, остальное отвергнуть.
2. ДО нормализации проверить phone/bank/note на13–19цифр с контрольной суммой Луна; похожее на PAN отвергнуть.
3. Для sbp нормализовать телефон к +7XXXXXXXXXX и проверить длину банка; для other проверить непустое примечание.
4. Записать разрешённые поля под partner_id текущего аккаунта; не хранить номер карты.

### Algorithm: MaskPhoneOutsideOwnerRegister

REQUIREMENT: `FR-partner-notifications-and-payouts-10`

Источник: `apps/api/src/routes/payout-details.ts`, `apps/api/src/payouts/payout-details.ts`, `apps/api/src/routes/exports.ts`.

1. В обычном ответе реквизитов применить maskPhone к сохранённому номеру.
2. Полный номер прочитать только при формировании реестра, после requireOwner.
3. Не подменять маской платёжный реестр: владелец использует его для ручного перечисления.

### Algorithm: RecordManualPayoutWithoutTransfer

REQUIREMENT: `FR-partner-notifications-and-payouts-11`

Источник: `apps/api/src/routes/admin.ts`, `apps/api/src/routes/exports.ts`.

1. Выдать владельцу реестр; не обращаться к банковскому API или YooKassa Payouts.
2. Владелец выполняет перечисление за пределами приложения.
3. Ручная отметка выплаты создаёт запись ledger kind=payout с ключом повторности, а не поручение перевода.
4. Автоматическую отправку по-прежнему считать отсутствующей; наличие экспорта не доказывает перечисление.
