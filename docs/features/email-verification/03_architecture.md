# Подтверждение почты — Architecture и исследование

Дата проверки: 2026-12-09. Источники проверены чтением, не предположением о текущем production.
Стиль: существующие web+Fastify API+PostgreSQL, новые сервисы/очереди не добавляются.

## Architecture Overview

```mermaid
flowchart LR
  P[PWA / Safari] --> W[Next web: settings + fixed confirm pages]
  W --> A[Fastify API: same-origin cookie boundary]
  A --> D[(PostgreSQL: account + pending + digest tokens + admissions)]
  A --> R[Resend HTTPS emails API]
  E[Existing erasure worker] --> D
```

## Проверенные исходники Tarelka

База `8080cd3da9fcf70ae1b4c13a4cf0c26eec2f7b88`.

| Источник | Наблюдение / влияние |
|---|---|
| apps/api/src/routes/auth-email.ts | register сейчас создаёт account(active), immediately link+201; это заменяется pending202 и final confirm201. Login legacy сохраняется, logout detach cookie сохраняет. me расширяется |
| apps/api/src/auth/password.ts | scrypt, normalizeEmail; bcrypt/правила длины Clipmkr не копировать |
| apps/api/src/session/create-device-session.ts; routes/scans.ts requireSession | SHA256 cookie, existing device_session без expires_at/revoked_at; anonymous_diary_expires_at НЕ auth expiry |
| apps/api/src/auth/link-session-to-account.ts | общий email/TG путь переноса дневника/карточек/сканов/согласия и бюджета; только final registration может вызвать его; invalidation при rebind добавляется здесь |
| packages/db/src/free-trial.ts; migrations/017_lifetime_free_trial.sql | Free=10 lifetime; lockScanBudget ПЕРВЫЙ перед account/session/budget locks. Новое подтверждение не даёт бюджет |
| routes/auth-telegram.ts; routes/auth-telegram-browser.ts | существующий finishTelegramLogin/link helper; сохраняется вход и revocation hook при реальной смене привязки |
| routes/account-delete.ts; apps/recognizer/src/consent/erasure-job.ts | erase_all сразу erasing, worker позднее detach/erased; tokens удалить в request TX и финально idempotent |
| packages/db/migrations/011_email_identity.sql | partial unique email для status<>erased; applied SQL не менять |
| apps/api/src/server.ts | глобальный onRequest limiter уже до parse; logger:false и controlled route templates, bodyLimit global16MiB; нужны отдельные 4KiB limits и Origin onRequest для новой поверхности/register |
| apps/api/src/env.ts; docker-compose.yml; .env.example | единственный API env-reader, APP_ORIGIN уже required; mail fields ещё нет; compose NODE_ENV production |
| apps/web/app/settings/email-auth.tsx; app/auth/auth-request.ts | register/login сейчас разделяют outcome ok; необходим отдельный verification_required, иначе202 будет ложным login-success |
| apps/web/middleware.ts; next.config.mjs | CSP nonce, connect-src self; сторонний email SDK в browser не нужен. При поиске активный SW этой ревизии не найден: нельзя объявлять его cache exclusions проверенными без runtime/file guard |

## Реальный образец Clipmkr

Локальная ревизия `d35c15bdbf3f01e4188d4a7494f06bc021b38906`.
Читались фактические `packages/db/src/support-email.ts`,
`apps/web/src/server/support/{mail,boundary,email-handler}.ts`,
`apps/web/src/lib/support-client.ts`; backlog также указывает migration023 и RecoveryForm.tsx.

- support-email: random32, digest-only,24h verify,60s/5email/30IP/5pair,10k capacity;
  account→sorted session→token locks, clock_timestamp после ожидания, одноразовый conditional update.
- mail: fixed HTTPS endpoint;8s timeout/abort;16KiB body;4 calls/process; accepted only valid2xx id,
  synthetic-only capture; delivery network вне transaction.
- boundary: same origin, JSON4096, rate before parse, no-store/no-referrer.
- support-client: fragment синхронно очищается до async, token только в памяти.

Не переносим SMTP, reset, support/billing gates, N5 env, bcrypt или session expiry/revocation columns.
Clipmkr подтверждает existing account: обязательная регистрация Tarelka — отдельный pending контракт,
не утверждаем, что donor содержит этот flow. Проверка исходников не подтверждает доставку Clipmkr.

## Component Breakdown и решения

1. API owns registration/verification/mail. Web получает только availability и outcomes. Новая миграция
   аддитивна: verified timestamp, pending, tokens, admissions, индексы/constraints/права n4_app.
   Координатор зарезервировал аддитивную migration018 для этой фичи; applied миграции не менять.
2. Pending — отдельная запись до account. Такая граница сохраняет existing requireSession/gates:
   незавершённая регистрация физически не может стать account через старый login.
   Регистрация в disabled не создаёт даже pending/новую device-session и не расходует anonymous identity.
3. Финальный pending consume + unique account INSERT + existing link/Free merge + pending delete атомарны.
   Same issuing cookie — proof контекста; other anonymous cookie требует исходный пароль, KDF вне TX.
   Issuing другого контекста автоматически не связывается. Для existing verification нужен sameaccount.
4. lockScanBudget берётся ПЕРВЫМ во всех новых issuance/confirm TX и existing logout/rebind/erase hooks;
   затем sorted admission advisory locks (если issuance), subject(account/pending), sorted session hashes,
   tokens. Этот консервативный порядок совместим с существующими budget/account/session операциями;
   он сериализует короткую DB-часть с auth/сканами и не означает списание бюджета.
   Cleanup — отдельная TX до subject locks; network/KDF вне locks. При реализации измерить блокировки,
   не выносить network в TX. Снижение contention — будущая оптимизация с отдельным concurrency proof.
5. Token pending/failed/unknown остаётся валиден по ownership/expiry: received email itself proves mailbox.
   Late delivery-state UPDATE не возвращает удалённый или заменённый token к жизни. Внешняя отправка,
   начатая до logout/erase, может прийти позже уже с недействительной ссылкой; отозвать доставленное
   письмо невозможно, UI объясняет получение нового. Известной доставки в ящик без webhooks нет.
6. Адрес/пароль уже введены в register; pending password_hash <=24h; rawpassword хранится только до
   request/KDF, форму после принятия очистить. При другом контексте пароль вводится повторно; токен
   не помещать в passwordless-login redirect/state/query. Fixed same-origin next=/settings.

## Technology Stack

| Слой | Технология | Причина |
|---|---|---|
| Frontend | existing Next15/React/PWA | existing settings и cookie flow |
| Backend | Fastify/Node22/TypeScript/native fetch | no SDK dependency required for one fixed endpoint |
| Database | PostgreSQL16 existing pg pool | uniqueness, advisory locks, conditional consume |
| Cache | none for auth | no-store; no verification in browser persistent storage |
| Queue | none | admitted synchronous send, honest unknown after crash, no token outbox |
| Infrastructure | existing compose/Caddy | secrets только api, no new published ports |

## External Dependencies

Каждая ссылка ниже открыта через web 2026-12-09. Короткие цитаты доказывают способность провайдера,
но не готовность конкретного аккаунта/domain. Provider id — принятие API, не mailbox delivery.

| Capability needed | Provider / API | Evidence | Verdict | Requirements relying on it |
|---|---|---|---|---|
| Синхронно принять письмо с sender/recipient/body, вернуть id | Resend POST /emails | [Send Email](https://resend.com/docs/api-reference/emails/send-email), checked2026-12-09: “Start sending emails through the Resend Email API.”; endpoint POST/emails, required from/to/subject, text/html, response id | CONFIRMED | FR-email-verification-6 |
| Отправлять с принадлежащего владельцу verified домена | Resend domains | [Verified Domains](https://resend.com/docs/dashboard/domains/introduction), checked2026-12-09: “add and verify at least one domain” | CONFIRMED | FR-email-verification-9 |
| Выделенный секрет с ограничением по домену/правам | Resend API keys | [Manage API keys](https://resend.com/docs/dashboard/api-keys/introduction), checked2026-12-09: “permission, and optional domain restriction” | CONFIRMED | FR-email-verification-9 |
| Идемпотентность одной выдачи при повторе сетевого request | Resend Idempotency-Key | [Idempotency Keys](https://resend.com/docs/dashboard/emails/idempotency-keys), checked2026-12-09: “Idempotency keys are kept in the system for 24 hours.” | CONFIRMED | FR-email-verification-6 |

Confidence: high по возможностям API (4 первичных источника + фактический donor), bounded по
конкретной готовности: владелец подтвердил, что sending domain НЕ настроен. Для disabled/test это
не blocker реализации. Live sending не проверено. География/доступность реальных почтовых ящиков,
доставляемость, iPhone cookie behavior этим research не установлены.

## Конфигурация и handoff владельцу

API-only, читается ТОЛЬКО apps/api/src/env.ts; compose wiring меняет integration owner.
Не добавлять ключи в NEXT_PUBLIC, build args, shared runtime env-reader web/recognizer или логи.

| Поле | disabled | test | resend |
|---|---|---|---|
| N4_MAIL_MODE | explicit disabled | explicit test + NODE_ENV=test | explicit resend |
| N4_MAIL_FROM | не нужно | не нужно, synthetic sender code-owned | обязательный sender выбранного verified домена |
| N4_RESEND_API_KEY | не нужен | не нужен | отдельный sending key с наименьшими правами |
| N4_EMAIL_ABUSE_HMAC_KEY | не нужен | 64hex synthetic fixture | отдельные 32 random bytes,64hex |
| APP_ORIGIN | existing validated origin | explicit test fixture origin | https://xn--80aaoue2am.site |

NODE_ENV production не допускает test. Missing/empty/unknown mode и bad enabled fields — startup
refusal, explicit disabled — рабочее приложение с честным503 для новой регистрации/send.
Владелец уже подтвердил отсутствие sending domain, поэтому первоначальное развёртывание использует
disabled, существующие login/TG/anonymous доступны; новый email-register сообщает недоступность.

Точная последовательность будущего включения (в этом PLAN не выполнялась):

1. Владелец выбирает принадлежащий ему domain/subdomain и From; добавляет его в Resend.
2. Resend выдаёт конкретные DNS records. Владелец публикует ИМЕННО выданные значения DKIM/SPF и
   другие обязательные записи панели; не придумывать DNS/name/value по документационному примеру.
3. В панели Resend получить verified sending status; отключить click/open tracking для auth-писем.
4. Создать новый key только для sending выбранного домена. Отдельно создать независимый HMAC secret.
   Оба вне Git, без печати/копирования ключей другого проекта, в защищённый API runtime env.
5. Заполнить N4_MAIL_FROM/N4_RESEND_API_KEY/N4_EMAIL_ABUSE_HMAC_KEY, выбрать resend и выполнить
   env-wiring/config checks; переход к mode resend — отдельное развёртывание владельца/координатора.
6. Только с отдельной авторизацией live-mail smoke на принадлежащий владельцу адрес: провайдер id,
   факт получения, explicit confirm; не писать token/key в evidence. API accepted не заменить mailbox proof.

Единственные внешние предпосылки: выбранный/verified sending domain+DNS, From, restricted Resend key,
новый HMAC secret для enabled режима, разрешённый адрес для будущей live проверки и реальный iPhone.
Ни одна не мешает писать и проверять код в disabled/test. Секреты runtime файла не читались/не печатались.

## Research path log

Прочитаны backlog+skills+actual auth/session/trial/erase → обнаружено несовпадение donor session schema →
выбран token invalidation без новой auth-lifetime → открыты4 первичных Resend pages → владелец уточнил
mandatory registration и отсутствие domain → добавлен pending boundary вместо активного unverified
нового аккаунта → подготовлены test/config handoff и concurrency gates.


## Reconciliation with Pseudocode

EV-V2 закрывается этой явной сверкой с восемью Algorithm блоками02_pseudocode; specification не меняется.
Миграция018_email_verification.sql реализует: account.email_verified_at; pending_email_registration
(id,email,password_hash,created_at,expires_at); email_verification_token (subject XOR account/pending,
purpose,digest,email_snapshot,issuing_session_hash,created/expiry/used/delivery); admission(id,created,
email_hash,ip_hash). Существующая device_session не получает invented expiry/revoked columns.

| Algorithm in02_pseudocode | Реализация / граница |
|---|---|
| Configuration and request boundary | email/config.ts, email/routes.ts privacy hook → global limiter → Origin → strict body |
| Legacy account state and anonymous access | routes/auth-email.ts me включая availability гостю; legacy login не читает pending |
| Atomic admission, replacement and token issuance | email/store.ts issue/admission; PostgreSQL global budget lock первым, hash-only tokens |
| Resend delivery outcome | email/mailer.ts + routes deliver; commit до сети, delivery UPDATE отдельно |
| Existing account confirmation | store.confirmExisting; sameaccount/current+issuing + conditional consume и verified update |
| Mandatory pending registration completion | store.completeRegistration; KDF внеTX, exact snapshot recheck, account/link/delete однаTX |
| Revocation, cleanup and capacity | db revokeSessionEmailTokens + link/logout/erase; cleanup <=100 rows/class/TX |
| Browser confirmation and PWA return | confirmation-screen + Pages document/SSR routes (см. реализацию ниже); финальное review pending |

Уточнение физической очистки без изменения логического TTL: expiry pending24h проверяется БД при
confirm. API обслуживает bounded cleanup раз в минуту и перед выдачей (без отправок); один тик
удаляет максимум100 expired pending rows. При максимуме10000 записей и доступной БД полный
backlog требует до100 минут; это не утверждение мгновенного физического удаления в момент expiry.
При остановленном API/БД физическое удаление ждёт восстановления. Эразура account snapshots выполняется
сразу при erase_all и не ждёт такого TTL; существующее обещание72h не меняется.

## Frontend EV-V1: dedicated document for the two fixed confirmation URLs

Actual Next15.5.29 production HTML showed App Router hoisting asynchronous framework chunks before
an ordinary native script in RootLayout head. That candidate did not meet EV-V1 and was replaced;
the specification was not weakened. Only `/auth/confirm-registration` and `/auth/verify-email` now use
Next's supported Pages Router, sharing `app/auth/confirmation-screen.tsx` and the existing controlled
EmailCredentialsForm. `pages/_document.tsx` emits the native synchronous nonce bootstrap in Head before
framework scripts; `pages/_app.tsx` imports the same global palette/local fonts and footer. No next/font
is used in Document. Unrelated App Router RootLayout and its Telegram behavior remain unchanged.
The confirmation pages structurally do not inherit that layout's SDK or TelegramAutoLogin.

Middleware conservatively recognizes percent-encoded static aliases and redirects recognized aliases
to the fixed canonical Pages path at the existing configured HTTPS APP_ORIGIN (already wired to web).
It uses neither arbitrary return input nor proxy-internal hostname/port. No token/query is extracted or
added to Location; browser preserves its original fragment until the canonical document clears it.
Both SSR handlers independently set private,no-store and
no-referrer. Existing CSP nonce/strict-dynamic is retained, with no global script policy weakening.
The security boundary is bootstrap before asynchronous executing JS/fetch/login/analytics; same-origin
preload traffic is not incorrectly claimed to be absent before HTML parsing.

The bootstrap saves only a validated43-character token in one in-memory window vault. Replayed React
StrictMode effects read that same owner; no token is put in query, props, storage or analytics. Reload
loses the token and explains reopening the email. Confirmation is explicit; foreign anonymous pending
contexts obtain an ordinary device cookie and must supply the original password after428. Existing
verification performs ordinary sameaccount login in the mounted shared form before explicit consume.
After proof, live me must establish verified state; focus/visibility and ephemeral auth notifications
refresh it without replaying mutations or moving cookies between contexts.

Settings and invitation share registration202 verification_required as a pending result, never successful
account creation. Password is cleared after accepted/ambiguous issuance; resend is explicit with fresh
password and cooldown/Retry-After feedback. Explicit unavailable availability hides registration inputs
while retaining legacy login/TG/anonymous routes. Existing verification is derived from server boolean,
not account age, Telegram or password success. In-flight privacy callbacks carry a local invalidation
generation: external auth change invalidates their actor-specific result without cancelling/replaying
DELETE or releasing the local busy lock prematurely. After accepted erasure, checked explicit logout
can detach this device for anonymous continuation while the72-hour account erasure continues.

Reconciliation: the same8 Pseudocode algorithms/entities remain; browser/PWA algorithm now maps to
confirmation-screen, confirmation-path, account-refresh, Pages document/SSR routes and shared settings
form/controller. Backend contracts, migrations, token/session authority and frozen spec remain unchanged.
Full combined review, sending-domain activation, actual mailbox delivery and physical iPhone remain
separate evidence; HTML/script ordering and browser fixtures are recorded in the FRONTEND receipt.

## EV-FR-1 — persisted inactive-session recovery

Independent final browser review found that reloading Settings after accepted erasure loses its
local erasing flag. Existing `auth/me` returned guest while the retained session still referenced
an inactive account, so scans correctly refused `account_erasing` and no logout control appeared.
The additive optional `session_reset_required: true` is returned only for that inactive binding.
It reveals no account ID/email/status and neither detaches the session nor grants anonymous access.
Normal guest responses remain compatible. The shared reader validates the optional boolean.

Settings and invitation show a generic explicit “Продолжить без аккаунта” recovery action for this
flag. Checked logout plus a fresh successful `me` must establish both `authenticated:false` and no
reset flag before claiming usable anonymous state. A failed read or still-flagged response keeps
recovery/retry available. No status is inferred as a new 72-hour promise; only the current accepted
erasure action retains its existing 72-hour feedback. Logout leaves erasure and lifetime usage intact.
No migration, registration proof, auth mutation, quota or implicit account merge is added.
