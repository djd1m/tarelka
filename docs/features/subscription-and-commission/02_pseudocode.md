# Фича `subscription-and-commission` — алгоритмы

> Исторический план15–29.09.2026; машинная трассировка восстановлена09.12.2026.
> Шаги ниже сохранены как требования/проектный алгоритм, а не отчёт о текущей готовности.
> Реальные автосписания и фискальный receipt в текущем адаптере не реализованы; частичный refund
> сейчас обрабатывается как полный. Перестановочность всех событий и бесконфликтная фиксация
> партнёра после новой подписки требуют отдельной проверки. Код денег здесь НЕ меняется,
> новый живой платёж/возврат/уведомление не запускался. Наличие REQUIREMENT не закрывает эти пробелы.
> CloudPayments из исторической альтернативы не является подключённым адаптером этого проекта.

Порядок шагов здесь — не стиль изложения, а сама защита
(`.claude/rules/security-operation-order.md`). Перестановка любой пары, помеченной ⚠, превращает
набор верных проверок в их отсутствие.

### Algorithm: CreateCheckout — `POST /api/v1/subscription/checkout`

REQUIREMENT: `FR-subscription-and-commission-1`
REQUIREMENT: `FR-subscription-and-commission-2`
REQUIREMENT: `AC-subscription-and-commission-1`


```
1. Ограничение частоты (общий хук onRequest, ДО разбора тела).
2. Сессия обязана быть связана с account. Нет — 401 unauthenticated.
   ⚠ Проверка входа ДО создания намерения: намерение без владельца никому не принадлежит.
3. Если у account уже есть подписка в статусе active — 409 already_subscribed.
4. Идемпотентность: (account_id, idempotency_key) уникальны. Повтор с тем же ключом
   возвращает ТО ЖЕ намерение, а не создаёт второе.
5. Записать payment_intent(status='created', price_minor из окружения, currency='RUB').
   ⚠ Идентификатор выдаётся ДО ухода к провайдеру (long-running-job: ручка, приходящая
   вместе с результатом, умирает вместе с оборванным ответом).
6. Запросить у провайдера форму оплаты. Сетевой вызов — ВНЕ транзакции.
7. Ответ: { intent_id, redirect_url }.
```

Три состояния намерения, различимые на экране: `created` (ждём оплату), `succeeded`, `failed(причина)`.
Молчание провайдера — `created`, никогда не «наверное, оплачено».

### Algorithm: HandlePaymentWebhook — `POST /api/v1/webhooks/payments/{provider}`

REQUIREMENT: `FR-subscription-and-commission-6`
REQUIREMENT: `FR-subscription-and-commission-7`
REQUIREMENT: `FR-subscription-and-commission-8`
REQUIREMENT: `FR-subscription-and-commission-9`
REQUIREMENT: `FR-subscription-and-commission-10`
REQUIREMENT: `AC-subscription-and-commission-2`
REQUIREMENT: `AC-subscription-and-commission-3`
REQUIREMENT: `AC-subscription-and-commission-4`
REQUIREMENT: `AC-subscription-and-commission-5`
REQUIREMENT: `AC-subscription-and-commission-6`


Самый опасный алгоритм фичи: здесь деньги превращаются в обязательства перед партнёром.

```
1. Прочитать СЫРЫЕ байты тела. Не разбирать.
2. ⚠ Проверить подпись по сырым байтам, сравнением постоянного времени.
   Не сошлась — 401, ничего не писать, в аудит.
3. ⚠ Проверить свежесть метки времени (ПОСЛЕ подписи: иначе время ответа
   различает «протухло» и «не сошлось").
4. Разобрать тело. Неизвестный тип события — 200 и запись в аудит (провайдер не должен
   ретраить то, что мы сознательно игнорируем), но НИЧЕГО не менять.
5. ⚠ ПОДТВЕРДИТЬ ПОДЛИННОСТЬ перезапросом статуса у провайдера — ДО открытия транзакции.
   ИСПРАВЛЕНО 2026-09-15 при реализации: первоначальная редакция плана ставила заявку ключа
   повторности ПЕРЕД перезапросом, то есть ровно в тот порядок, против которого предостерегал
   урок N1, на который план же и ссылался. Подделка с угаданным идентификатором заявила бы
   ключ первой, и НАСТОЯЩЕЕ уведомление было бы отброшено как дубль. Заодно исчезают две
   другие беды: соединение пула не удерживается во время ответа провайдера, а его
   недоступность случается ДО любой записи, и откатывать нечего.
   Недоступен → 503 (ретраибельно), ничего не записано. Не сошлось → 400, ничего не записано.
6. Открыть транзакцию.
7. ⚠ Заявить ключ повторности АТОМАРНО:
      INSERT INTO payment_event (provider, provider_event_id, payload_sha256)
      ON CONFLICT (provider, provider_event_id) DO NOTHING RETURNING id
   Пустой результат И ЕСТЬ «уже обработано» → COMMIT, 200, выйти.
   Не «прочитать, потом записать»: две попытки приезжают ОДНОВРЕМЕННО.

   ПОЛЕ ключа у ЮKassa: отдельного идентификатора события провайдер не присылает, поэтому
   тождество события составляют ДВА его поля — тип события и идентификатор объекта
   (`payment.succeeded:2f3a…`). Оно одинаково во всех попытках доставки одного события и
   различно у двух разных: успех и возврат по одному платежу — разные события.
8. Сверить сумму с ценой подписки. Расходится → платёж записать, начисление НЕ делать,
   пометить needs_review. Расхождение суммы — либо смена цены, либо подделка.
9. ⚠ Перестановка решена ПОСТРОЕНИЕМ, а не сравнением версий: продление ТОЛЬКО удлиняет
   период (`GREATEST(current_period_end, now()) + N дней`), возврат только прекращает
   подписку. Обработчик перестановочен — событие, приехавшее не по порядку, не откатывает
   состояние. Это второй из двух ответов, которые называет `incoming-webhooks.md`, и он
   дешевле версионирования.
10. По типу события:
      payment.succeeded  → записать payment(gross, fee, net) + продлить период подписки
                           + AccrueCommission (шаг 3)
      payment.refunded   → ApplyRefund (шаг 4)
      payment.chargeback → ApplyRefund (шаг 4, kind='chargeback')
      payment.failed     → счётчик неудач продления, при третьей → expired
11. COMMIT. Платёж и начисление ложатся ОДНОЙ транзакцией: частично применённое событие
    показало бы выручку без обязательства или наоборот.
12. 200.
```

### Algorithm: AccrueCommission — вызывается ВНУТРИ транзакции шага 2

REQUIREMENT: `FR-subscription-and-commission-11`
REQUIREMENT: `FR-subscription-and-commission-12`
REQUIREMENT: `FR-subscription-and-commission-14`
REQUIREMENT: `AC-subscription-and-commission-8`
REQUIREMENT: `AC-subscription-and-commission-10`
REQUIREMENT: `AC-subscription-and-commission-11`


```
1. Найти attribution аккаунта со статусом activated. Нет — выйти, комиссии не существует.
2. Если partner.account_id == плательщик → выйти (самореферал; уже отбивается при атрибуции,
   здесь ПОВТОРНО, потому что деньги делают попытку осмысленной).
3. Определить партнёра-получателя:
      если у подписки уже есть commission_partner_id — взять ЕГО (ADR-012, фиксация при первой
      оплате: иначе поздняя смена атрибуции крадёт доход у первого партнёра);
      иначе проставить commission_partner_id = partner.id ОДИН раз.
4. rate := partner.commission_rate_bp (базисные пункты, по умолчанию 5000 = 50 %).
   Ставка живёт НА ПАРТНЁРЕ, не константой: обязательство бессрочно, а менять его для новых
   партнёров право должно остаться.
5. amount_minor := net_minor * rate / 10000, округление вниз (в пользу продукта, чтобы сумма
   начислений никогда не превысила полученное).
6. net_minor <= 0 → выйти. Положительного начисления с неположительных денег не бывает.
7. INSERT commission_entry(kind='accrual', partner_id, payment_id, amount_minor = +amount,
   available_at = paid_at + окно возврата).
```

### Algorithm: ApplyRefund

REQUIREMENT: `FR-subscription-and-commission-13`
REQUIREMENT: `AC-subscription-and-commission-7`


```
1. Найти payment по provider_payment_id. Нет — в аудит, выйти (возврат по неизвестному платежу
   не выдумываем).
2. Пометить payment.status = refunded | chargeback.
3. Найти начисление по этому платежу. Есть → INSERT commission_entry(kind='clawback',
   amount_minor = −(сумма начисления)).
   ⚠ Компенсирующая ЗАПИСЬ, а не UPDATE и не DELETE: леджер append-only (ADR-013),
   иначе история «было начислено и отозвано» исчезает вместе с доказательством.
4. Если баланс партнёра стал отрицательным — это законное состояние: долг гасится из будущих
   начислений. Выплата при отрицательном балансе невозможна.
5. Прекратить подписку немедленно при chargeback; при обычном возврате — по правилу провайдера.
```

### Algorithm: RenewSubscriptions — воркер продлений

REQUIREMENT: `FR-subscription-and-commission-4`
REQUIREMENT: `AC-subscription-and-commission-16`


Продление — это долгая задача с внешним вызовом, значит применяется тот же каркас, что у
распознавания: аренда строки, а не очередь в памяти.

```
каждые N минут:
  1. Взять в аренду до K подписок, у которых current_period_end <= now и status in (active, past_due):
        UPDATE subscription SET leased_until = now() + interval, lease_fence = lease_fence + 1
        WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED) RETURNING ...
  2. ⚠ Закрыть транзакцию аренды ДО обращения к провайдеру: соединение пула не удерживается
     во время чужого ответа.
  3. Для каждой: инициировать автоплатёж с идемпотентным ключом
     (subscription_id + номер периода) — повтор воркера не создаёт второй платёж.
  4. Результат приходит ВЕБХУКОМ (шаг 2), а не ответом на этот вызов: ответ может оборваться,
     вебхук — нет.
  5. Запись результата проверяет lease_fence: устаревшая аренда обязана затронуть НОЛЬ строк.
```

### Algorithm: Выплата — `POST /api/v1/admin/payouts`

REQUIREMENT: `FR-subscription-and-commission-16`
REQUIREMENT: `AC-subscription-and-commission-9`


```
1. Вызывающий обязан быть в закрытом списке владельцев В КОДЕ. Не в списке — 404 (не 403:
   403 подтвердил бы существование кабинета).
2. available := SUM(commission_entry.amount_minor) WHERE partner_id = X
                AND available_at <= now()  — начисления и обратные списания вместе.
3. Запрошенная сумма > available → 422 с названным available. Никогда не «выплатим, потом сверим».
4. INSERT commission_entry(kind='payout', amount_minor = −сумма, note = способ и дата).
   Выплата — такая же запись леджера, как начисление: баланс остаётся суммой записей.
5. Идемпотентность: (partner_id, payout_key) уникальны — двойной клик не выплачивает дважды.
```

### Algorithm: ResolveScanLimit — связь подписки с потолком

REQUIREMENT: `FR-subscription-and-commission-3`
REQUIREMENT: `FR-subscription-and-commission-20`
REQUIREMENT: `AC-subscription-and-commission-12`


```
limit := есть ли у account подписка со status='active' И current_period_end > now()
           ? N4_SCAN_LIMIT_PRO
           : N4_SCAN_LIMIT_USER
```

Подписка проверяется в ТОЙ ЖЕ транзакции, что и списание квоты (иначе между проверкой и
списанием подписка успевает истечь). Отсутствие любой из переменных — отказ старта, не дефолт.

### Algorithm: CancelAndPreservePaidPeriod

REQUIREMENT: `FR-subscription-and-commission-5`
REQUIREMENT: `AC-subscription-and-commission-17`

Источник: `apps/api/src/routes/subscription.ts`, `packages/shared/src/domain/commission.ts`.

1. Проверить account текущей сессии, иначе401/404.
2. UPDATE своей active/past_due подписки: status=canceled, canceled_at=now; current_period_end не уменьшать.
3. Фоновая выборка продлений исключает canceled; effectiveScanLimit учитывает оплаченный срок.
4. По окончании срока вернуть Free-правило текущей реализации. Исторический дневной Free не является новым решением о тарифе.

### Algorithm: ReadPartnerAndOwnerCabinets

REQUIREMENT: `FR-subscription-and-commission-17`
REQUIREMENT: `FR-subscription-and-commission-18`
REQUIREMENT: `FR-subscription-and-commission-19`
REQUIREMENT: `AC-subscription-and-commission-18`
REQUIREMENT: `AC-subscription-and-commission-19`

Источник: `apps/api/src/routes/earnings.ts`, `apps/api/src/routes/admin.ts`.

1. По аккаунту найти своего partner; для владельца дополнительно requireOwner с закрытым списком кода,
   отказать404. Список владельцев уже расширен входом по email после исторического telegram-only плана.
2. Партнёру отдать движения без персональных данных плательщика и суммы вычисленные из ledger.
3. Владельцу агрегировать выручку, подписки и партнёров за выбранное окно, предоставить ручную отметку выплаты.
4. Историческое требование полного баланса не подтверждается этим документом: текущий earnings LIMIT200
   может ограничить расчёт баланса, хотя owner SUM использует всю историю. Это известное расхождение, не новый PASS.

### Algorithm: PreviewMonthlyPayout

REQUIREMENT: `FR-subscription-and-commission-15`
REQUIREMENT: `AC-subscription-and-commission-21`

Источник: `packages/shared/src/domain/commission.ts` (previewNextPayout), `apps/api/src/routes/earnings.ts`.

1. Вычислить ближайшее5-е число.
2. Для начисления использовать available_at=paid_at+holdDays; зрелое к этой дате включить в выплату,
   остальные начисления показать как переносимые.
3. Проверка13/14дней в исторической постановке относится к точной границе available_at;
   календарный прогноз не означает, что приложение отправило деньги.

### Algorithm: ValidateMoneyConfiguration

REQUIREMENT: `AC-subscription-and-commission-13`
REQUIREMENT: `AC-subscription-and-commission-14`

Источник: `packages/shared/src/config/env.ts`, `packages/shared/src/domain/commission.ts`, `tests/unit/config.test.ts`, `tests/unit/source/commission.test.ts`.

1. При старте проверить обязательные цену, лимитPro и hold-период; отсутствующий/невалидный параметр отвергнуть с именем.
2. В формулах gross/fee/net/ledger использовать целые копейки и floor при проценте, не десятичные рубли.
3. Статический страж и unit-проверки отделены от подтверждения фактического удержания эквайером;
   no provider income_amount приводит к needs_review, а не к выдуманной комиссии.

### Algorithm: RestrictCheckoutSurface

REQUIREMENT: `AC-subscription-and-commission-15`

Источник: `apps/web/app/pro/screen.tsx`, `apps/web/app/pro/page.tsx`, `apps/web/app/pro/return/screen.tsx`.

1. Определить Telegram-контекст существующим механизмом web-приложения.
2. В Mini App не показывать форму оплаты картой; браузерный web-контекст может использовать checkout.
3. Исторический критерий отсутствия ссылки у бота/MiniApp нуждается в проверке конкретных кнопок/страниц;
   восстановленная связь не утверждает, что эта поверхность сегодня полностью проверена.

### Algorithm: LabelPaymentEvidenceHonestly

REQUIREMENT: `AC-subscription-and-commission-20`

Источник: `docs/features/subscription-and-commission/05_completion.md`, `apps/api/src/payments/provider.ts`.

1. Перед отчётом прочитать фактический payments mode/provider и наличие результата проверки внешнего сервиса.
2. Fake/mock/test-store результаты именовать именно так; без ключа и живого подтверждения написать
   «живой приём денег НЕ проверен».
3. Не считать HTTP200 страницы/фальшивый webhook/документированную формулу подтверждением реальной оплаты.
