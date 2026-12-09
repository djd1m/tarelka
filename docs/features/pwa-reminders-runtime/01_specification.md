# PWA reminders runtime — Specification

Дата: 2026-12-09. Стадия: **PLAN revision; независимая ревалидация pending**.
Первый PLAN на `312544a` получил NEEDS WORK в frozen report `b4dcf260`. Будущая R0 source
база: `ede56e05eddf29b82c282a421b91cd9b8caf6054`, с финальным email frontend; только docs здесь.
Область: устанавливаемый анонимный клиент, public-only SW, opt-in, серверная подписка,
расписание и настоящий Web Push sender CODE. Реальные permission/send/device проверки и
активация не выполнены. Старая design-stage READY не является разрешением на runtime IMPLEMENT.

## User Stories

- US-PWAR-1: как посетитель, хочу установить «Тарелку» с иконкой и работать без регистрации.
- US-PWAR-2: как пользователь, хочу отдельно выбрать вопросы об обеде/ужине, местное время,
  паузу и отключение, чтобы получать только выбранные напоминания.
- US-PWAR-3: как пользователь общего устройства, хочу, чтобы выход/смена/удаление прекращали
  старые отправки, а открытие не раскрывало чужие данные или остаток на экране блокировки.
- US-PWAR-4: как оператор, хочу ограниченную доставку, уборку и выключатель, чтобы сбой
  провайдера/процесса не создавал повторы и без конфигурации сеть оставалась выключена.

## Requirements

### FR-pwa-reminders-runtime-1 — Установка без требования почты

SHALL сохранить существующие manifest, start_url `/`, standalone, PNG192/512 и бренд. Добавить
Apple touch icon180 из существующего брендового ассета, проверить обрезку на устройстве;
новая художественная иконка не входит в этот runtime. iPhone: Share → «На экран Домой», для
Safari26 — «Открывать как веб-приложение». Telegram WebView: инструкция открыть внешний браузер.
Browser prompt доступен только при реально полученном beforeinstallprompt; standalone — только
наблюдение текущего окна. Нельзя обещать обнаружение всех установок/перенос cookie из Safari.

### FR-pwa-reminders-runtime-2 — Явный opt-in и локальный выбор

SHALL показывать необязательное объяснение и независимые выключенные категории lunch/dinner.
Время HH:mm, видимая IANA-зона, quiet interval и pause выбираются/подтверждаются человеком.
Предложения12:30/19:00 и22:00–09:00 не становятся согласием. Перед native prompt требуется
прямое нажатие «Включить выбранные напоминания», secure context, active SW, PushManager и
Notification; на iOS требуется подходящий Home Screen контекст. `default`, `denied`, unsupported,
отказ сервера или отсутствие VAPID capability не дают enabled. На загрузке запроса нет.
Permission запрашивается в обработчике жеста, не после сетевого await; предварительные данные
готовятся заранее. Нельзя тайно подписываться на новые категории после уже выданного permission.

### FR-pwa-reminders-runtime-3 — Остаток фото и приватный экран блокировки

SHALL читать свежий `GET /api/v1/auth/me` и его `free_trial` для остатка внутри приложения,
используя серверную entitlement. Существующий индикатор Free в приложении сохраняется;
выбор show_remaining относится только к новой панели напоминания. Free — 10 попыток за всё время, без ежедневного пополнения;
nullable/неполные исторические данные не превращаются в точное число. При нуле нет обещания
бесплатного анализа, при Pro Free не выдаётся за текущий лимит. Низкий остаток ≤3 показывается
только внутри приложения при пользовательском выборе «Показывать остаток»; отдельной внеплановой
push-кампании нет. Push по умолчанию и в первой реализации не содержит ни числа остатка,
ни тарифа, фото, ккал, еды, имени, почты или сведений об оплате. Текст: «Тарелка» /
«Заглянете в приложение?»; выбранный lunch/dinner остаётся серверным назначением времени.
Вопрос «Как прошёл обед/ужин?» показывается внутри после новой проверки личности; календарь
дневника остаётся в московской зоне. Возможность числа на lock screen отложена.

### FR-pwa-reminders-runtime-4 — Одна текущая личность установки

SHALL держать одну активную серверную привязку на browser/SW-контейнер и endpoint, используя
отдельную непрозрачную HttpOnly install-cookie плюс `n4_session`. Клиентский UUID не является
правом владения. Несколько вкладок разделяют одну привязку; отдельные Safari/Home Screen или
браузеры не объявляются одним устройством/аккаунтом по user-agent/fingerprint. Новое связывание
требует текущей сессии, явного opt-in и expected generation. Login/registration-confirm/
Telegram link, logout, switch, erasure и withdraw consent атомарно увеличивают поколение,
отзывают старую подписку/очередь до смены личности. Автоматического наследования push согласия нет.

### FR-pwa-reminders-runtime-5 — Расписание без поздних дублей

SHALL планировать только выбранные времена в выбранной зоне, не менять зону по серверу/IP и
не менять её молча во время поездки. При DST gap пропустить несуществующее время; при fold
использовать первую возможность. При смене расписания пересчитать следующий будущий момент,
без catch-up; окно актуальности задания15минут. Quiet/paused подавляют, а не переносят на утро.
Для установки и категории уникален local_date независимо от версии/поколения; дополнительный
cooldown20ч per installation+category и максимум2 distinct admissions per installation+UTC-day
защищают от смены зоны/времени. Retry сохраняет original admitted_at и его UTC-day, не создаёт
второй admission, не переписывает category.last_admitted_at новым временем и не занимает новый день. Уже допущенное
в этот день не повторяется после редактирования. Вопрос не подавляется чтением дневника: эта
реализация не делает выводов о питании и не получает медицинские данные для расписания.

### FR-pwa-reminders-runtime-6 — Ограниченный настоящий sender

SHALL реализовать настоящий Web Push transport CODE с RFC8291 encryption/VAPID через библиотеку
web-push и контролируемый Node HTTPS-вызов; no-op/fake только для тестов/disabled режима.
Sender — отдельный модуль/таймер внутри существующего api, не новый седьмой сервис и не
recognizer, которому ключ push не нужен. Режим `disabled` по умолчанию. Test transport доступен
только локально внедряемому fixture constructor при `NODE_ENV=test`; ни env hostname, ни live
factory/переключатель не включают fixture bypass. `live` требует валидных ключей, subject и
непустого выбранного подмножества code-owned versioned provider policy
`webpush-providers-20261209-v1`: exact `web.push.apple.com`, `fcm.googleapis.com`,
`updates.push.services.mozilla.com`. Primary evidence каждого и предел Apple subset в03.
`N4_PUSH_ALLOWED_HOSTS` может только выбирать эти записи, но НЕ определять universe.
Unknown/unmapped/absent/empty policy/selection, wildcard/suffix/произвольное env расширение
отказывают при live startup; capability не выдаёт available/public key для невалидной policy.
Неизвестный будущий hostname остаётся unsupported до reviewed code policy change.
Не настроенный live — ошибка старта; disabled не требует секретов и не
создаёт подписки/задания/сетевые вызовы. Private VAPID есть только у api sender, public key можно
отдать клиенту. План не генерирует и не включает реальные ключи.

### FR-pwa-reminders-runtime-7 — Безопасный клик и свежая личность

SHALL игнорировать любой присланный URL и использовать единственную code-owned цель
`${APP_ORIGIN}/?reminder=1`. Payload ≤512 UTF-8 bytes: `{v:1,event_id:UUID,expires_at:ISO}`;
ни owner/account, ни подписи входа, ни категории/бюджета. SW всегда показывает code-owned copy,
иконку, tag по event_id; не интерпретирует payload как HTML. По клику закрыть уведомление,
сначала navigate существующее окно на фиксированную цель или openWindow этой цели, затем focus;
успех focus без navigate не считается безопасным возвратом. После navigation приложение очищает старый UI
и читает auth/me no-store. Focus/наличие окна/успех postMessage не подтверждают личность.
`reminder=1` — только сигнал обновления, вопрос и остаток требуют текущего API состояния.

### NFR-pwa-reminders-runtime-1 — Public-only cache

SHALL регистрировать `/sw.js` scope `/`, `updateViaCache:'none'`, script header no-cache.
Только точный build allowlist public offline.html, иконок, шрифтов и immutable Next static
чанков без query. Ни `/`, navigation HTML, RSC/prefetch, `/api/**`, auth, diary, settings,
result, capture, cabinet/admin, `/c/**`, photos/presigned/image optimizer, ни non-GET,
cross-origin, credentials/token query не записываются ни в CacheStorage, ни в IndexedDB/SW.
Deny применяется до cache lookup и storage write; unknown network-only. Offline navigation
показывает статический нейтральный offline.html без старой личности/успешной съёмки.
SW не читает сессию/фото/квоту и не вызывает API из push. Только свои versioned caches очищаются.

### NFR-pwa-reminders-runtime-2 — Trust boundary, locks and lifecycle

SHALL применять существующий rate limiter до разбора тела, exact Origin=APP_ORIGIN,
JSON и Fetch-Metadata refusal для cross-site, cookie-only авторизацию новых PWA-маршрутов,
строгие схемы/размеры, server-resolved actor+install-cookie, no-store. Дополнительный
PWA mutation лимит5/мин на установку и20/мин на IP не меняет существующие rates.
Весь lock order описан в03: global scan-budget advisory → accounts sorted → sessions sorted
→ installations sorted → prefs/schedules → dispatch → idempotency receipts. Это будущий
порядок после R3 caller refactor, не заявление о нынешнем исходнике: completeRegistration
сейчас держит hash-ordered sessions до INSERT account, email login — target account, browser
Telegram — challenge locks перед общим finish. Hook не меняет уже взятые locks задним числом;
R3 обязан согласовать actual callers, сохранив proof/replay/budget/rollback и global lock первым.
Отзыв и допуск сериализуются; сеть после commit. Допуск, выигравший до отзыва, может закончиться
нейтральным уведомлением: уже отданное провайдеру/ОС не обещается отозвать. Ключи/endpoint шифруются
в БД отдельным keyring только api sender; в логи идут enums/counters без сырого Error.message.
Bounded cleanup: endpoint active≤90д после последнего клиента; revoke стирает secret в транзакции;
installation tombstone/dispatch≤30д, mutation receipt≤24ч; erasure стирает привязку/историю сразу.

### NFR-pwa-reminders-runtime-3 — Честная доставка и доступность

SHALL ограничить tick60с, batch50, до4 отправок одновременно, абсолютный deadline10с,
queued lease30с с fencing и expiry15мин. `sending` не передаётся другому воркеру: после crash/
неопределённого ответа — terminal delivery_unknown, без автоматического resend. До handoff
допустимы максимум3 попытки только при доказанном отказе до отправки байтов либо явном HTTP429
с Retry-After; прочие5xx/timeouts/reset неоднозначны и не ретраятся. 404/410 стирают подписку;
401/403 останавливают live sender как config fault; expiry/stale/revoked не отправляются.
Provider accepted не называется delivered. Основные цели≥44px, visible focus, labels,
320/375/1280px; denied/unsupported/offline/disabled оставляют приложение доступным.

## Acceptance Criteria

### AC-pwa-reminders-runtime-1
Scenario: SC-PWAR-1 Install without registration
Given Safari/iPhone, standalone, Android browser или Telegram WebView без аккаунта
When выбран install
Then показана честная инструкция/реальный prompt, иконка проверяема и анонимный путь доступен;
нажатие CTA не доказывает установленность и не создаёт аккаунт.

### AC-pwa-reminders-runtime-2
Scenario: SC-PWAR-2 Optional permission and explicit choices
Given default/denied/granted/unsupported или sender disabled
When открыт экран и затем выбран прямой enable с категориями/часами/зоной
Then permission не запрашивается на mount, denied/disabled не дают enabled, granted требует
подтверждённой сервером текущей привязки и выбранных настроек.

### AC-pwa-reminders-runtime-3
Scenario: SC-PWAR-3 Budget inside and neutral outside
Given remaining=3/null/0 либо Pro и пользователь вернулся из push
When обновлён auth/me
Then показан свежий допустимый остаток/неизвестно и локальный вопрос; OS payload/copy не содержат
бюджета/здоровья/личности, квота и тарифы не меняются и при нуле нет free обещания.

### AC-pwa-reminders-runtime-4
Scenario: SC-PWAR-4 Shared device and atomic identity revocation
Given установка анонимная/A и параллельный logout/login B/confirm/erase/withdraw
When send claim соревнуется с изменением личности или B знает UUID A
Then возможен только текущий generation; чужая мутация404, старые queued отменены, secret стёрт;
старый допуск может завершить только нейтральный push, его клик не показывает A пользователю B.

### AC-pwa-reminders-runtime-5
Scenario: SC-PWAR-5 DST, quiet, edit and duplicate worker
Given выбраны lunch/dinner в IANA зоне и два воркера/изменение времени/переезд
When наступает due/gap/fold/quiet/pause либо прошло15мин
Then выполняются правила DST, актуальная версия, dedup вне версии/поколения,20h cooldown
per installation+category и2 distinct admissions per installation+UTC-day; retry сохраняет original
admitted_at/его день, не добавляет второй admission. Нет catch-up; день дневника не меняется.

### AC-pwa-reminders-runtime-6
Scenario: SC-PWAR-6 Sender and bounded failures
Given disabled/live-invalid либо local fake push endpoint с202/429/404/410/401/timeout
When sender запущен или воркер падает после handoff
Then disabled даёт0 запросов, live-invalid отказывает при старте, retry ограничен условиями,
expired subscription очищена и ambiguous sending не переотправляется; accepted≠delivered.

### AC-pwa-reminders-runtime-7
Scenario: SC-PWAR-7 Fixed notification click and fresh auth
Given payload содержит external/javascript/protocol-relative URL, старый event или открытое окно B
When push показан/нажат
Then content code-owned, цель только APP_ORIGIN/?reminder=1, stale скрыт, focus не доказывает
личность, UI очищается и no-store auth/me предшествует вопросу/остатку.

### AC-pwa-reminders-runtime-8
Scenario: SC-PWAR-8 No private cache across users
Given A открыл auth/diary/settings/result/photo/API/RSC и затем вышел, сеть пропала и вошёл B
When cache inspected, SW updated и открыт offline экран
Then ни один private response/URL/токен не записан; только точный public allowlist и нейтральный
offline fallback, private deny действует до чтения/записи; update не обслуживает старый shell A.

### AC-pwa-reminders-runtime-9
Scenario: SC-PWAR-9 Malformed, forged and repeated mutations
Given cross-site Origin, неверные cookie, чужой endpoint, oversized body, UUID retry или SSRF URL
When обрабатывается PWA mutation/send
Then rate до parse, origin/actor/ownership до записи, лишние поля/URL отклонены, idempotency
не раскрывает другой generation, endpoint не переезжает между чужими установками и сетевой
вызов не достигает localhost/private IP/redirect; логи не содержат секретов.
Named negative control AC9-N1: valid public HTTPS `https://example.com/push/synthetic` вне
`webpush-providers-20261209-v1` отвергается даже при listing в N4_PUSH_ALLOWED_HOSTS;
live startup/capability refusal и0 DNS/HTTP requests. Registration/send тоже reject unknown,
если их проверяют изолированно с таким endpoint, без секрет-bearing egress.
Named positive control AC9-P1: exact `updates.push.services.mozilla.com` с валидным selected
subset проходит pure policy validation с синтетическим subscription, без обращения к Mozilla.
Private/mixed/mapped/rebinding DNS и redirect проверяются отдельно; признанный hostname сам
по себе не обходит сетевые ограничения, не доказывает подписку/доставку и не расширяет universe.

### AC-pwa-reminders-runtime-10
Scenario: SC-PWAR-10 Cleanup, rollback and accessible fallback
Given endpoint null-expiry, клиент не открывал90д, revoke/erasure либо новая версия SW
When выполнены cleanup/kill switch/update и UI открыт320/375/1280px с клавиатурой
Then secrets/tombstones очищены по срокам, erasure не ждёт30д, disabled не копит due,
rollback оставляет kill worker и public caches очищаются; есть labels/focus/44px и честный fallback.

## Scope and gates

Все десять критериев — будущая приёмка, не выполненные тесты. Код включает настоящий sender,
но release с `disabled` может быть готов отдельно от реальной доставки. Реальная доставка,
контролируемая подписка и наблюдение на iPhone — отдельный явно разрешённый устройством прогон;
на этой стадии запрещены внешние push/email/DNS/production изменения. Независимый VALIDATE
проверяет точную hash-ревизию, а не переиспользует отчёт design-stage.
