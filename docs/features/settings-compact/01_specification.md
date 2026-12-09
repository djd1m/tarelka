# Компактные настройки — Specification

Статус: PLAN, реализация и независимая валидация ещё не заявлены. Источники и границы: [brief](00_brief.md). Машинные ключи ниже объявлены только заголовками `### FR-settings-compact-n` и `### AC-settings-compact-n`; их точные claims находятся в pseudocode.

## User Stories

| Story | Ценность | Требования |
|---|---|---|
| US-settings-compact-1 | Как посетитель хочу найти камеру, дневник, подписку и помощь на одном коротком экране, чтобы продолжить нужное действие | 1, 6, 10 |
| US-settings-compact-2 | Как пользователь хочу войти по почте или Telegram и понимать результат, чтобы использовать свой аккаунт без потери дневника и ошибок входа | 2, 3, 4, 5, 9 |
| US-settings-compact-3 | Как владелец данных хочу различать отзыв согласия и удаление, чтобы подтвердить именно нужное последствие | 7, 8, 11 |
| US-settings-compact-4 | Как пользователь хочу видеть только поддерживаемые возможности аккаунта, чтобы не принять макет за работающую проверку почты | 12 |

## Functional Requirements

### FR-settings-compact-1

После успешного чтения `me` landing использует структуру макета: header с видимым «К камере» (`/`) и «Дневник» (`/diary`), заголовок, строка аккаунта, список трёх переходов, закрытый по умолчанию раздел «Данные и приватность». Гость получает одну основную кнопку «Войти»; авторизованный пользователь — email или «Вход через Telegram» и небольшой «Выйти» с доступным именем, поясняющим «на этом устройстве». Синтетические имена/аккаунты, demo-toolbar, сравнение и simulated toasts не попадают в приложение.

### AC-settings-compact-1

на 375px после ready ровно 7 видимых landing-действий (2 header + account action +3 строки + summary); footer и раскрытые/служебные состояния считаются отдельно. SC-01, SC-02.

### FR-settings-compact-2

Один контроллер settings читает сессию. До результата показывается «Проверяем вход…», без формы/кнопки гостевого входа и без Telegram login. Только успешный HTTP-ответ с корректным `data.authenticated: boolean` может дать ready guest/authenticated; ошибочный статус, невалидный JSON/shape и network failure дают видимую ошибку с «Повторить». Roles optional boolean валидируются; неизвестная/некорректная роль не даёт прав и не выдаётся за owner. Устаревший ответ после нового refresh, logout или unmount не перезаписывает актуальное состояние.

### AC-settings-compact-2

loading не мигает guest; failed me остаётся error, retry делает read и latest request wins. SC-03, SC-04.

### FR-settings-compact-3

«Войти» открывает доступный диалог с входом/регистрацией по почте: labels, `type=email`, `autocomplete=email/current-password/new-password`, минимум 8 знаков, существующий POST login/register и сообщения о неверной паре, занятой почте, `account_erasing`, network/503/429. Email submit — единственное основное действие формы; пока POST pending повтор блокируется. Успех сохраняет сообщения о создании аккаунта/переносе дневника, очищает пароль и повторно читает `me`. Диалог закрывается после подтверждённого authenticated `me`; успех POST с failed refresh сообщает «вход выполнен, не удалось обновить аккаунт» и предлагает только повтор чтения, не повтор POST. Закрытие во время pending не отменяет уже отправленный вход и не создаёт дубликат; завершение обновляет общий статус. При закрытии до успеха секретный пароль очищается, email можно сохранить в памяти компонента; данные не пишутся в storage/URL/log.

### AC-settings-compact-3

ошибочный ввод остаётся исправляемым, success notice виден после закрытия, один POST на pending submit. SC-05, SC-06, SC-07.

### FR-settings-compact-4

Telegram располагается вторым способом внутри auth-диалога; сохраняются `botDeepLink` из server config, CSP nonce, существующая challenge/callback логика, popup в пользовательском click, timeout/retry/error и очистка pending callback при unmount. В Mini App остаётся корневой TelegramAutoLogin; браузерная кнопка не появляется там принудительно. После authenticated `me` отдельного предложения Telegram login нет. Открытие legal ссылки не демонтирует auth dialog/Telegram component.

### AC-settings-compact-4

ошибка/отмена Telegram не объявляет вход успешным, закрытый диалог не оживляет старую попытку. SC-08.

### FR-settings-compact-5

Небольшое действие выхода отправляет существующий POST logout, блокирует повтор и честно сообщает network/non-2xx failure; при ошибке не показывает успешный выход. После успешного POST повторно читает `me`, показывает гостя только при подтверждённом `authenticated:false`. Неуспешный refresh оставляет ошибку с retry чтения. Отвязка касается этой сессии устройства; UI не обещает удаление аккаунта/дневника.

### AC-settings-compact-5

успешный выход переводит в guest и возвращает фокус на «Войти»; failure остаётся доступен и не показывает ложный success. SC-09.

### FR-settings-compact-6

Всегда доступны ровно один `/pro` «Подписка» и один `/support` «Поддержка». Третья строка — единственный `/cabinet`: owner → «Кабинет» с ролью владельца (и партнёра при наличии), иначе partner → «Партнёрский кабинет», иначе → «Партнёрская программа». Подпись не авторизует доступ: API продолжает решать права. Повторных camera/diary/cabinet ссылок в account body нет. Не копировать из макета жёсткий username поддержки: `/support` сохраняет конфигурационный Telegram redirect и email fallback.

### AC-settings-compact-6

все комбинации ролей, включая owner+partner и owner-only, дают один cabinet; guest/обычный пользователь не теряет путь программы. SC-01, SC-02.

### FR-settings-compact-7

Native details «Данные и приватность» закрыт в landing, открывается клавиатурой/касанием. После раскрытия authenticated пользователь видит два различных действия с последствиями до подтверждения: отзыв — карточки закроются немедленно, дневник останется; удаление аккаунта и данных — необратимо, в течение 72 часов. Первое нажатие открывает отдельный доступный диалог с заголовком, последствиями и явной отменой; только второй confirm разрешает mutation. При открытии фокус на безопасном действии «Отмена». Cancel/Escape закрывают без запроса и возвращают фокус к trigger. Гость видит объяснение необходимости входа и путь к auth dialog; активного guest DELETE нет.

### AC-settings-compact-7

предупреждения видны при каждом раскрытии/подтверждении; cancel никогда не вызывает DELETE. SC-10, SC-11.

### FR-settings-compact-8

Confirmed action отправляет один `DELETE /api/v1/account` с credentials и `{confirm:true,scope:'withdraw_consent'|'erase_all'}`. Пока pending повторные privacy mutations блокируются; pending/result остаются видимы, даже если details свернули. Success withdrawal и deletion различаются; deletion означает «Удаление запущено…72 часа», а не уже стёртые данные. Network/5xx/401/422/409 не превращаются в success: 401 объясняет вход и предлагает восстановить сессию; `erasure_already_running` сообщает «Удаление уже запущено», не запускает его снова автоматически. Повтор после ошибки возможен только новым явным действием.

### AC-settings-compact-8

scope запроса соответствует выбранной подтверждённой операции, outcome виден и повтор не отправляется из рендера. SC-12, SC-13.

### FR-settings-compact-9

Правовые документы используют реальные `/legal/privacy`, `/legal/terms` и существующий общий SiteFooter (включая его реквизиты), без дублирующего settings footer. Ссылки формы открываются новой вкладкой с `noopener noreferrer`; почта, пароль, выбранный режим и открытый диалог сохраняются при переходе и возврате. Юридические ссылки узнаваемы и подчёркнуты, navigation rows/buttons — без подчёркивания.

### AC-settings-compact-9

открытие legal страницы не заменяет форму и не отправляет credentials. SC-14.

### FR-settings-compact-10

CSS ограничен settings-контейнером/модулем; запрещены blanket `a`, `button` и `:root` overrides из статического макета. Сохраняются текущая палитра и локальные шрифты. Header, строки, summary, logout, mode/submit/close/confirm/cancel и управляемые кнопки Telegram имеют практическую область ≥44×44 CSS px. При 320/375/1280 CSS px Chromium и WebKit нет горизонтального overflow, длинный email переносится; диалог прокручивается по высоте и все поля/действия достижимы. Один main; корректные button/link/details semantics; dialog имеет доступное имя, modal focus trap, Escape, видимый focus и возврат на существующий trigger либо логичный replacement после auth/logout. Смена режима не теряет focus и сообщает выбранный режим.

### AC-settings-compact-10

проверены Tab/Shift+Tab/Space/Enter/Escape и 28 базовых профилей (7 состояний × Chromium 320/375/1280 + WebKit 375), с отдельными error/pending сценариями. SC-15, SC-16.

### FR-settings-compact-11

Переупаковка UI не изменяет auth/session cookie, server-role authority, consent-before-diary, DELETE auth/scope validation, quota/trial/attribution, support configuration или CSP. Незащищённая/истёкшая сессия не получает успешный sensitive action. Email/role/error текст выводится как text React, не HTML. Credentials не попадают в URL/storage/log/screenshot fixtures; тесты используют reserved `.test` и синтетические данные.

### AC-settings-compact-11

auth bypass/cross-account попытка остаётся rejected existing API; injection отображается текстом; 429 виден и не запускает автоповтор POST. SC-17, SC-18, SC-19.

### FR-settings-compact-12

Под строкой аккаунта предусмотрена архитектурная точка подключения будущего email-verification panel от общего account state; эта фича не добавляет неизвестные поля `Me`, статусы verified, отправку/повтор письма, Resend, PWA-install или push UI. Невидимый seam не должен добавлять пустой отступ или фокусируемую заглушку. Существующая регистрация сохраняет свой текущий success контракт до интеграции отдельной email-фичи; outcome adapter оставляет расширение для `verification_required` / pending / check-mail и не трактует неизвестный будущий outcome как authenticated/account-created. Требование владельца об обязательной проверке при новой email-регистрации реализует следующая email-фича, не второй набор форм.

### AC-settings-compact-12

все семь состояний содержат только реальные возможности; никакого network вызова проверки почты нет. SC-20.

## Criterion scenarios

Все SC имеют префикс `SC-settings-compact-`; краткий `SC-01` выше — ссылка на одноимённый сценарий ниже. Полное распределение по слоям: [план проверок](coverage.md).

| Criterion | Scenario |
|---|---|
| AC-settings-compact-1 | SC-settings-compact-01 — Compact ready states; SC-settings-compact-02 — Role precedence |
| AC-settings-compact-2 | SC-settings-compact-03 — Honest account read; SC-settings-compact-04 — Latest account response |
| AC-settings-compact-3 | SC-settings-compact-05 — Email sign-in and migration; SC-settings-compact-06 — Credential errors; SC-settings-compact-07 — Successful POST failed refresh |
| AC-settings-compact-4 | SC-settings-compact-08 — Telegram continuity |
| AC-settings-compact-5 | SC-settings-compact-09 — Confirmed device logout |
| AC-settings-compact-6 | SC-settings-compact-01 — Compact ready states; SC-settings-compact-02 — Role precedence |
| AC-settings-compact-7 | SC-settings-compact-10 — Privacy safe cancellation; SC-settings-compact-11 — Honest guest privacy |
| AC-settings-compact-8 | SC-settings-compact-12 — Distinct confirmed mutations; SC-settings-compact-13 — Mutation failures |
| AC-settings-compact-9 | SC-settings-compact-14 — Legal preserves form |
| AC-settings-compact-10 | SC-settings-compact-15 — Modal keyboard lifecycle; SC-settings-compact-16 — Responsive visual scope |
| AC-settings-compact-11 | SC-settings-compact-17 — Auth bypass and account boundary; SC-settings-compact-18 — Text injection; SC-settings-compact-19 — Rate limited credentials |
| AC-settings-compact-12 | SC-settings-compact-20 — Verification seam only |

## BDD Scenarios

```gherkin
Scenario: SC-settings-compact-01 — Compact ready states
  Given guest, email, Telegram, owner and partner synthetic successful me responses
  When settings is ready at 375 CSS px with privacy closed
  Then each state has 7 visible landing actions excluding footer and dialogs
  And /, /diary, /pro, /support and /cabinet each occur once in landing
  And the account action is one sign-in or one device logout

Scenario: SC-settings-compact-02 — Role precedence
  Given authenticated me with owner+partner, owner-only, partner-only or neither
  When settings renders the third navigation row
  Then its sole /cabinet label is Cabinet for owner, Partner cabinet for partner, otherwise Partner programme
  And no UI role choice grants a server permission

Scenario: SC-settings-compact-03 — Honest account read
  Given me is delayed, fails with network/503, has malformed JSON or invalid authenticated shape
  When settings loads or refreshes
  Then pending shows no guest auth controls
  And failures show a recoverable account-read error rather than guest
  And explicit retry reads me without posting credentials

Scenario: SC-settings-compact-04 — Latest account response
  Given account read A is delayed and a newer read B follows auth or logout
  When B completes before A
  Then A cannot restore the old identity or role
  And unmounted components ignore stale results

Scenario: SC-settings-compact-05 — Email sign-in and migration
  Given a guest opens login or registration with valid synthetic credentials
  When one submit succeeds and me confirms authenticated
  Then the form uses the existing login/register endpoint once while pending
  And password is cleared and the dialog closes
  And account-created or diary-migrated feedback remains visible on settings

Scenario: SC-settings-compact-06 — Credential errors
  Given login/register returns invalid credentials, email_taken, account_erasing, network failure or 503
  When the pending submit completes
  Then the error is visible and the editable form can be corrected
  And the account is not marked authenticated
  And closing a pending dialog cannot submit a second request or retain its password

Scenario: SC-settings-compact-07 — Successful POST failed refresh
  Given credentials were accepted but the following me read fails
  When the result is shown
  Then the UI says sign-in succeeded but account refresh failed
  And retry sends only me until authenticated is confirmed
  And there is no guest flash or automatic credential replay

Scenario: SC-settings-compact-08 — Telegram continuity
  Given a browser user chooses secondary Telegram sign-in or the app runs inside Telegram
  When challenge loading, cancellation, timeout, popup failure or dialog close occurs
  Then existing nonce/config/challenge/retry behavior remains usable in the browser
  And stale callbacks cannot complete after unmount
  And Mini App retains root auto-login without forced browser widget

Scenario: SC-settings-compact-09 — Confirmed device logout
  Given an authenticated account and one logout action
  When logout fails or succeeds and its refresh fails or confirms guest
  Then failures are visible without false guest/success
  And pending prevents a duplicate POST
  And confirmed guest focuses Sign in without promising deletion

Scenario: SC-settings-compact-10 — Privacy safe cancellation
  Given authenticated settings with privacy initially closed
  When privacy opens and either distinct action is chosen then Cancel or Escape is pressed
  Then the correct consequences were visible before and in confirmation
  And focus returns to its trigger and no DELETE was sent

Scenario: SC-settings-compact-11 — Honest guest privacy
  Given me confirms a guest or the account cannot be checked
  When privacy is opened
  Then there is no enabled account deletion or withdrawal mutation
  And a guest is told to sign in without a promise of anonymous data erasure

Scenario: SC-settings-compact-12 — Distinct confirmed mutations
  Given an authenticated user reads and confirms withdrawal or erasure
  When confirmation is submitted twice while pending
  Then only one DELETE sends confirm true and the selected scope
  And feedback distinguishes cards closed with diary kept from erasure started within 72 hours
  And pending/result feedback remains visible outside collapsed details

Scenario: SC-settings-compact-13 — Mutation failures
  Given DELETE returns network/5xx, 401, 422 or erasure_already_running 409
  When the response is handled
  Then no new erasure or withdrawal success is fabricated
  And the relevant recovery or already-running message is visible
  And retry requires a fresh explicit action rather than an automatic DELETE

Scenario: SC-settings-compact-14 — Legal preserves form
  Given registration has a synthetic email, password and selected register mode
  When privacy or terms opens from its native link in another tab and the user returns
  Then the same dialog, mode and input values remain
  And the legal URL is real with noopener noreferrer and no credentials
  And SiteFooter is present once

Scenario: SC-settings-compact-15 — Modal keyboard lifecycle
  Given an auth or destructive confirmation dialog is open
  When Tab, Shift+Tab, mode Space/Enter, close and Escape are used
  Then focus stays within the modal and remains visible on the selected mode
  And confirmation starts on Cancel and dismissing restores its trigger
  And auth success or logout moves focus to an existing meaningful control

Scenario: SC-settings-compact-16 — Responsive visual scope
  Given the seven guest/login/register/Telegram/email/owner/partner examples and a long email
  When Chromium 320/375/1280 and WebKit 375 profiles render settings
  Then no page horizontal overflow occurs and modal content is reachable by scrolling
  And controlled primary targets measure at least 44 by 44 CSS px
  And settings styling does not restyle links/buttons on diary, pro or cabinet

Scenario: SC-settings-compact-17 — Auth bypass and account boundary
  Given a guest or expired session and an attempted forged owner/account identity
  When existing protected API actions are requested
  Then the server resolves the actor from its session and rejects unauthorized access
  And deletion accepts no client-supplied foreign account identifier
  And settings does not present rejection as success

Scenario: SC-settings-compact-18 — Text injection
  Given account/error strings contain HTML-like or SQL-like injection text
  When settings renders the response or sends synthetic credentials
  Then rendered strings are text without executing HTML or scripts
  And unchanged backend input validation and parameterized queries retain authority
  And no credentials are stored or logged by the new UI

Scenario: SC-settings-compact-19 — Rate limited credentials
  Given existing auth protection returns HTTP 429
  When login/register receives that response
  Then a wait message is visible and pending clears
  And no automatic credential retry or additional authentication endpoint is introduced

Scenario: SC-settings-compact-20 — Verification seam only
  Given any of the seven base account/form examples
  When settings renders and account state changes
  Then it makes no email-verification request and shows no invented verified badge or disabled feature placeholder
  And a later panel can receive the authoritative account state under the account row
```

## Out of scope

Email verification/provider, anonymous erase API, partner cabinet fixes, calendar/photos, new subscription/payment behavior, PWA/install/push, migrations and global layout/viewport accessibility remediation. Existing global maximumScale limitation is recorded, not silently counted as fixed. This is a focused accessibility/behavior check, not a full WCAG certification.
