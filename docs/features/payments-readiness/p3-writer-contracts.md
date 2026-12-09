# P3: денежные записи и ручной разбор возвратов

Реализация соответствует замороженной спецификации SHA256 `6987d7a5bd29af9259b463a28c2126b2024b3d5f2a9f6f381491d62fc2b0aa3d`. Это контракт конкретного рабочего блока, а не независимый REVIEW и не разрешение включить реальные платежи. Миграция 022, снимки/dispatch P1 и адаптеры P2 остаются их принятыми контрактами.

## Покупка и проверка результата

`routes/subscription.ts` принимает только `{idempotency_key, receipt_email}` в пределах 4096 байт. Нужен активный авторизованный аккаунт; Telegram с `email=NULL` допустим. Почта для чека — отдельный подтверждённый пользователем контакт оплаты, который не меняет почту входа, её верификацию или привязку аккаунта. Мутации проверяют настроенный Origin и Fetch Metadata до разбора. Ответы закрытого контура имеют `private, no-store` и `no-referrer`.

Маршрут использует настоящий Ready-адаптер с идентичностью и фискальным профилем. `serializePaymentPurchase` → P1 `createOrReusePaymentIntent` замораживают цену, период, чек, return URL и полные байты. Повтор с тем же ключом использует сохранённый снимок даже после смены цены/периода/домена. Другая почта/идентичность с этим ключом конфликтует. Активный оплаченный период и другой открытый intent запрещают новую покупку. Legacy-поля не превращаются в доказанную provenance.

Известный provider ID проверяется только GET независимо от возраста intent. Без ID выполняются queue → настоящий `prepareDispatch` → немедленный `createAdmittedPayment` в исходном бюджете P2 ≤5 секунд. Сетевой вызов происходит вне SQL-транзакции. Неизвестный результат сохраняет intent/ключ и возвращает 503; завершение исходного dispatch — best effort, без новой аренды.

Обе канонические формы P1 остаются без изменений:

- Checkout: ровно `intent_id,payment_state,redirect_url,fulfillment_state,refund_state,receipt_registration,current_period_end,mode`. Только pending с непустым HTTPS URL получает 201. Paid/canceled/needs_review/unconfirmed получают 200 и `redirect_url:null`; pending без URL становится unconfirmed.
- Owned intent GET `/api/v1/subscription/intents/:id`: та же информация без redirect и с `refunded_minor`. Неверный UUID, неизвестный и чужой intent — 404. Статус оплаты относится к этому intent и его payment, а не к любой другой подписке пользователя.
- Subscription GET: ровно `status,current_period_end,price_minor,canceled_at,mode,paid_access,manual_renewal`. `price_minor` — текущее предложение для ручной оплаты, исторические цены не переписываются. `paid_access` требует активного аккаунта и будущей оплаченной даты; просроченный active отображается expired. `canceled_at:null` присутствует и при отсутствии подписки.

## Единое применение подтверждённых фактов

`billing/application.ts:applyVerifiedPayment({pool,identity,holdDays},remote,refund?)` используется checkout, webhook и reconcile. Provider/source и GET проверены до начала транзакции. Порядок блокировок: account `NO KEY UPDATE` → intent → payment → все затронутые/будущие partner по UUID `FOR UPDATE` → subscription. Перед вставкой first-paid/уведомления блокируется также возможный партнёр первого платежа. Это сохраняет совместимость с budget-first PWA/link/erase и FK уведомления другого аккаунта без глобальной блокировки денежных операций.

События и платежи используют полную идентичность provider/environment/merchant и новые индексы 022; старого `ON CONFLICT(provider,event_id)` нет. Legacy NULL не принимаются автоматически. Ошибка SQL откатывает и claim события. Подтверждённая сумма, order, валюта и состояние проверяются; конфликт идентичности/суммы/ID не превращается в выдачу доступа. Известная отмена не может перейти в успех при противоречивом повторе.

Выдача периода отмечается `fulfillment_state=granted` один раз из frozen period. Повтор не продлевает период и не начисляет комиссию. Несовпадение суммы блокирует выдачу/комиссию. Правильная сумма с неизвестной fee выдаёт период, но fee/net сохраняются NULL, комиссия отсутствует, fee_missing остаётся причиной разбора. Исторические fee/net не дополняются догадками. Immutable first-paid 019 fixed/none/legacy_unresolved не заменяется. Регистрация чека — отдельный факт; succeeded не регрессирует в pending, доставки письма код не обещает.

После удаления аккаунта поздний проверенный ответ сохраняет только финансовый tombstone: без восстановления контакта/байтов/fingerprint, без доступа и redirect. Разрешённый P2 остаток — одна ранее допущенная попытка в её исходном бюджете. Старый автоматический полный clawback из `commission/accrue.ts` удалён; решения записывает только ограниченный review.

## Возвраты, удержание и решение владельца

Возврат поступает только после GET самого возврата и исходного платежа. P1 `recordVerifiedPaymentRefund` сохраняет точные отдельные ID/время/суммы и вычисляет сумму distinct под блокировкой платежа. Превышение gross и изменение доказательств того же ID откатывают факты и event, без clamp. До успеха возврат создаёт verified original unfulfilled/held и first-paid decision, без доступа/комиссии. Последующий success не обходит hold. Partial не закрывает доступ и не списывает всю комиссию; full также ждёт отдельного решения. Полный возврат означает ровно sum=gross.

Owner GET `/api/v1/admin/refund-reviews` возвращает `{entries,next_cursor}`. Каждая строка имеет ровно `payment_id,created_at,gross_minor,refunded_minor,refund_state,refund_version,fulfillment_state,original_accrual_minor,current_clawback_minor,expected_end,review_reason,receipt_registration`. Нет контактов, account ID и provider payload. Keyset сохраняет шесть знаков микросекунд; limit 1…100, default 50. `expected_end` клиент пересылает без преобразования через JavaScript Date.

POST `/api/v1/admin/refund-reviews/:paymentId/resolve` принимает только `idempotency_key,expected_refund_version,entitlement_action,expected_end,new_end,target_clawback_minor,evidence_ref` (4096 байт). Evidence — закрытая ссылка-идентификатор 1…128, не URL/свободная заметка. После ожидания блокировок заново проверяются текущий активный owner/сессия, digest, snapshot/provenance и точный конец периода. Ответ `{resolution_id,target_clawback_minor}`: 201 новая запись, 200 тот же ключ/hash. Другой hash и устаревшие digest/end дают 409. Старый успешный replay не снимает новый hold.

`preserve` сохраняет доступ; held partial/unfulfilled может выдать frozen период и комиссию один раз, full/unfulfilled не выдаёт ничего. `set_end` разрешён только связанному уже выданному single-funded периоду при точном expected_end и start<new_end≤expected_end. Нельзя исправлением отменить блокер суммы/provenance/snapshot. Целевая накопленная коррекция находится между уже списанным и исходным начислением; добавляется только разница, нулевая разница не создаёт ledger entry. Resolution и связь delta неизменяемы. Снимается только совпавший refund digest; fee_missing/blocked остаются блокерами.

Выплата под partner lock повторно читает `readPartnerReviewBalance` из P1. Та же формула используется earnings и CSV: hold — оставшееся созревшее начисление затронутого платежа за вычетом всех его clawback, payable — зрелый полный баланс минус hold. Исторические суммы и микросекундный cursor сохранены, добавлены `held_for_review_minor,payable_minor`; долг остаётся отрицательным. CSV не предлагает отрицательную выплату и показывает удержание. Если выплата закоммичена раньше нового возврата, она остаётся историческим фактом и может возникнуть долг.

## Порт обслуживания и конфигурация для root

`billing/reconcile.ts` экспортирует:

```ts
reconcileKnownPaymentIntents(
  deps: { pool: DbPool; payments: PaymentProvider; holdDays: number },
  options?: { limit?: number; concurrency?: number },
): Promise<{ checked: number; applied: number; unavailable: number }>
```

Defaults 20/4; значения выше 20 ID/4 запросов отвергаются. Только уже известные ID выбранной идентичности с ожидаемым состоянием/регистрацией чека. Только GET и общий application, без create/card-store/автоплатежа. Внутренний per-pool keyset с точными микросекундами предотвращает голодание последующих ID; перезапуск повторяет безопасные GET. Root владеет заменой старого renewal-loop, таймером не чаще одного раза в 15 минут, nonoverlap и drain.

Единственные дополнительные поля в `server.ts`: subscription получает `periodDays,holdDays` из `deps.config.subscription`; admin получает `appOrigin` из `deps.config.appOrigin` и `holdDays` из `deps.config.subscription`. Значения обязательны, без догадок о 14 днях/домене и без чтения env в маршрутах. Общую PWA/bootstrap/Compose конфигурацию интегрирует root.

## Проверки и границы доказательства

Новые проверки используют изолированный настоящий PostgreSQL n4_test: checkout/replay/config freeze, exact refunds, unknown fee, held payout/CSV, stale review и обе очередности refund↔payout, review↔new refund, review↔erase. Отдельные native-adapter loopback HTTP счётчики доказывают erase-before-admission=0 POST, admission-first≤1 исходный POST без late grant/contact/redirect и просроченный token=0 POST. Реальные application B→notification A против PWA link/erase A в обеих очередностях наблюдают PostgreSQL lock wait и успешно завершаются. Старые положительные webhook fixtures создают новые известные снимки; исторические NULL строки не «чинятся» ради зелёных тестов. Ручные повторные оплаты моделируются после конца периода.

Seeded guard mutations и точные итоговые команды/числа находятся в приватной terminal receipt этого блока. Документы OpenSpec/p-replicator проверяют трассируемость требований; это не замена независимому денежному/безопасностному review. Физический S3, браузер P4, реальные ключи/магазин, чеки провайдера, внешняя доставка, реальные списания/возвраты/выплаты и публикация этим блоком не проверяются и не выполняются. Реальные платежи остаются выключенными до отдельного подтверждения готовности магазина и разрешённой проверки root.
