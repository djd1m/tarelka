# Подтверждение почты — Specification

Стадия: PLAN, 2026-12-09, с обязательным подтверждением новой регистрации (уточнение владельца); это контракт реализации, не заявление о готовности.
Основа: `8080cd3`, backlog `docs/backlog/pwa-email-verification-resend.md` (AC-EMAIL-1…10).
DOCUMENT_ROLE_MAP: specification=01_specification.md; pseudocode=02_pseudocode.md;
architecture=03_architecture.md; refinement=04_refinement.md; completion=05_completion.md.
TARGET_CATALOG: docs/features/email-verification. Все пять ролей заданы, смешения с корневыми документами нет.

## Product brief и границы

Пользователь существующей PWA подтверждает принадлежащий ему адрес письмом Resend и продолжает
работать в браузере или установленной PWA. Telegram остаётся вторым способом входа.
Используем существующий scrypt, cookie `n4_session`, active/erasing/erased и серверный бюджет Free.
Новая email-регистрация завершается ТОЛЬКО после подтверждения почты: token+исходная anonymous session, либо token+исходный пароль
в другой anonymous session. До этого существует pending challenge, но нет account, привязки сессии, переноса дневника
или объединения бюджета. Старые email-аккаунты и Telegram входят по прежним правилам, анонимная
работа продолжается. Verified не становится новым gate платежей/функций для существующих аккаунтов.
Новый pending account/status не вводим. Ссылка сама по себе не авторизует посетителя.
Password reset/forgot, смена email, автоматический merge email/TG, magic login, SMTP, webhooks,
новая квота, реальные платежи и сторонняя поддержка исключены. Будущая смена email обязана обнулить
verified и отозвать токены; публичного маршрута смены адреса здесь нет.

Числа ниже — явное feature-решение по образцу Clipmkr, а не ограничения тарифа Resend.
Критерий успеха выпуска: 10 AC имеют выполненные проверки; доставка и физический iPhone имеют
отдельные доказательства и не выводятся из mock/desktop тестов.

## Функциональные требования

### FR-email-verification-1

Аддитивная миграция добавляет nullable `account.email_verified_at`. Все существующие email-аккаунты при миграции
получают NULL; legacy парольный вход/Telegram/платёж его не устанавливают. Новая регистрация
создаёт account сразу с verified только в транзакции успешного consume и доказательства исходного контекста (FR-11). `/api/v1/auth/me`
для authenticated возвращает `email_verified: boolean` из актуального account и
`email_verification_available: boolean` из валидированной конфигурации. Для email=NULL verified=false,
предложение отправить письмо отсутствует. Ошибка чтения статуса отображается как недоступность,
не как подтверждение или новая анонимная личность.

### FR-email-verification-2

Для существующего аккаунта отправка — явный POST вошедшего пользователя с active аккаунтом и email;
получатель извлекается из БД, client email/account_id запрещены. После legacy login показывается
«Почта не подтверждена» и явное «Отправить письмо». Новая регистрация немедленно отправляет challenge
и показывает «Проверьте почту»; завершённая регистрация до consume запрещена (FR-11).
Выдача: randomBytes(32).base64url (43 символа), БД хранит только SHA-256 digest, account_id XOR pending_registration_id,
purpose='verify', email snapshot, issuing_session_hash, created_at, expires_at, used_at,
delivery_state=pending|accepted|failed|unknown. Срок ровно 24 часа от времени БД.

### FR-email-verification-3

Для существующего account confirm требует предъявленную существующую cookie-сессию того же account, active account,
сохраняющуюся связку issuing session с тем же account, неизменный email и неиспользованный токен,
expires_at > clock_timestamp(). Текущая сессия может отличаться от issuing (Safari/PWA).
Один условный UPDATE consumes токен и запись verified выполняются в одной транзакции;
два concurrent confirm дают ровно один успех. GET страницы ничего не подтверждает. Pending registration завершается отдельным FR-11 контрактом.
Для existing-flow неверный владелец, неизвестный, использованный, заменённый, истёкший токен имеют один 410
`verification_invalid`, без раскрытия email/аккаунта. Нет cookie/входа — 401 `authentication_required`.

### FR-email-verification-4

Новая допущенная выдача атомарно гасит все прежние незатраченные verify-токены этого account или pending,
включая failed/unknown. Выход или смена привязки device_session навсегда гасит токены, выданные
ЭТОЙ сессией (в том числе pending), в той же транзакции. Последующий вход этой же cookie не оживляет их.
Другие issuing sessions сохраняют полномочия; выход из consuming session запрещает её confirm,
но не отзывает письмо другой issuing session. `erase_all` сразу удаляет все verify-токены
аккаунта и обнуляет email_verified_at в транзакции перехода erasing; финальная эразура повторяет
удаление безопасно. `withdraw_consent` не меняет подтверждение и доступ к входу.

У Tarelka нет server-side expires_at/revoked_at у device_session; anonymous_diary_expires_at — срок
анонимного дневника, не срок входа. «Активная сессия» здесь означает существующую строку с неизменной
связкой account_id и действующей предъявленной cookie для текущей сессии, плюс неотозванный токен
для issuing. Новую общую политику истечения auth-сессий не вводим. Удалённая/отвязанная issuing
строка и истёкший verification-токен не дают подтверждения; UI предлагает войти и запросить новое письмо.

### FR-email-verification-5

Admission в PostgreSQL, до платного вызова: cooldown 60 секунд по нормализованному email,
не более 5 попыток/email за скользящий час, 30/IP-prefix/час, 5/email+IP-prefix/час.
Использовать существующий trusted-proxy нормализатор (/24 IPv4, /48 IPv6) и отдельные
HMAC-SHA256 ключи email/IP с domain separation; никаких новых fingerprint/free-budget ключей.
Capacity: не более 10 000 строк в каждой из token/admission таблиц; общий advisory lock делает
check+insert атомарным между процессами. Отказ 429 с Retry-After (секунды до первого допуска,
минимум 1), capacity 503; отклонённый/disabled/уже verified запрос не создаёт новый token.
Допущенная попытка расходует admission независимо от failed/unknown, возврата лимита нет.
Cooldown и счётчики проверяются после auth и до выдачи; до JSON действует общий onRequest limiter.

### FR-email-verification-6

API-only адаптер делает POST https://api.resend.com/emails с Bearer, from, to[1], subject,
text/html; фиксированный endpoint, redirect:error. Внешняя сеть только после commit выдачи;
таймаут 8 s, abort, ограничение ответа 16 KiB, максимум 4 in-flight вызова на процесс.
2xx с валидным непустым id <=256 символов без пробелов/control — accepted (принято провайдером).
Явный не-2xx — failed; timeout/network/обрыв/плохой или слишком большой 2xx body — unknown.
Передача accepted в БД не подтверждает адрес; сбой фиксации результата — 503 unknown в UI.
Pending после падения процесса трактуется как unknown, не как delivered; фоновых повторов нет.
`Idempotency-Key: n4-verify/<token-row-uuid>` не содержит token/email и один для одной выдачи.
Автоматического повтора/очереди нет: новый клик после cooldown — новая выдача и новый key.
Failed/unknown токен может подтвердить адрес, если письмо всё же пришло: наличие ссылки проверяется
тем же contract; доставка не является дополнительным полномочием.

### FR-email-verification-7

Ссылка составляется только из валидированного APP_ORIGIN (боевой ожидаемый origin:
https://xn--80aaoue2am.site), фиксированный `/auth/verify-email#token=<token>` для существующего аккаунта или
`/auth/confirm-registration#token=<token>` для pending. Эти два пути заданы кодом.
Никакие Host/forwarded-host/query не становятся origin. Клиент синхронно удаляет fragment через
history.replaceState ДО fetch/login/analytics, хранит токен только в памяти текущей формы.
Подтверждение — явная кнопка. После login в этой же форме токен остаётся в памяти; при reload/уходе
нужно снова открыть письмо. Return — только code-owned список `/settings`, `/`, `/diary`;
любое иное значение, включая //, external, javascript, encoded/backslash — `/settings`.
Первый выпуск использует фиксированный `/settings`, произвольный return сервер не принимает.

### FR-email-verification-8

Страница различает: проверка состояния, войдите в тот же аккаунт, готово к подтверждению,
подтверждаем, подтверждено, недействительная/просроченная ссылка, лимит, offline,
ошибка/неподтверждённая отправка и почта не настроена. Есть выход в приложение и запрос нового письма.
«Письмо принято к отправке. Проверьте почту» не обещает доставку. В disabled: «Отправка писем пока
не подключена», без «отправлено». UI без Telegram redirect. Текущий статус обновляется через me
после confirm, login и при focus/visibilitychange возвращённой PWA (с cleanup listeners и дедупликацией).
Разные cookie-контексты Safari/PWA не объединяются; обычный парольный вход сохраняет текущие
правила переноса анонимного дневника/бюджета, verification не вызывает дополнительный link/merge.

### FR-email-verification-9

Режим задаётся API-only N4_MAIL_MODE из закрытого disabled|test|resend; absent/empty/unknown
отклоняются при старте. Интеграция задаёт disabled явно до подготовки владельцем Resend.
Disabled не требует mail-секретов и send отвечает 503 `email_unavailable` без выдачи токена.
Resend требует N4_MAIL_FROM (один валидный mailbox с optional display name, без CR/LF),
N4_RESEND_API_KEY и независимый N4_EMAIL_ABUSE_HMAC_KEY (64 hex =32 random bytes), HTTPS APP_ORIGIN;
пустое/невалидное значение валит старт API. Key не используется вместо HMAC и наоборот.
Test допускается только NODE_ENV=test с внедрённым capture и synthetic адресами .test/.invalid/
example.com/.net/.org (или их поддоменами); без capture send отказывает. Test не вызывает сеть,
не попадает в production. Никакого копирования ключей других проектов или доступа web/recognizer.

### FR-email-verification-10

Новые POST-маршруты: глобальный limiter onRequest → строгий Origin === APP_ORIGIN (missing/null
тоже отказ 403) → Content-Type application/json, лимит 4096 bytes → strict schema → current auth
→ DB admission/token mutation → commit → сеть → отдельная фиксация outcome.
Existing send body `{}`; existing confirm `{token: 43-char base64url}`.
Register `{email,password}`; complete registration `{token,password?}`; password обязателен при другой session; никаких account/return полей. Непредусмотренные поля отвергаются.
Request/response/page содержат private,no-store и Referrer-Policy:no-referrer включая ошибки,
429 и 413 на этой поверхности. Токены/пароли/cookies/key/URL/recipient/provider body не пишутся
в журналы/аналитику; допустимы только route template, request id, outcome, duration.

### FR-email-verification-11

Обязательное подтверждение новой регистрации: POST `/api/v1/auth/register` при disabled отвечает
503 `email_unavailable` ДО account/pending/session/budget мутаций, существующая анонимная cookie
сохраняется. При настроенном test/resend: boundary/validation → scrypt ВНЕ TX → TX admission и
pending challenge → commit → send; ответ 202 `{verification_required:true,email}` только при
accepted, failed/unknown — 503 с тем же recovery направлением, без «регистрация завершена».
Форма сразу переключается в проверку почты и разрешает ограниченный повтор регистрации с теми же
данными. Никаких автоматических фоновых resend.

`pending_email_registration`: UUID id, normalized email UNIQUE, password_hash, created_at,
expires_at<=24h. Не account и не identity для других API. Если email уже занят не-erased account,
сохраняется существующий 409 email_taken. При повторном запросе pending под admission lock новая
выдача заменяет password_hash/expiry и гасит предыдущие токены атомарно; право возникнет только
из новой ссылки и исходной сессии либо нового введённого пароля. До подтверждения email никому не принадлежит в
системе; старое письмо после замены недействительно. Pending/password hash не возвращаются UI.
Суммарная ёмкость pending <=10000, fail-closed под тем же capacity lock.

Регистрация разрешена в anonymous контексте; существующий authenticated account даёт 409
`already_authenticated`, с предложением выйти, без перепривязки. Если cookie отсутствует,
обычная device-session создаётся при enabled register и возвращается cookie, без переноса данных.
Issuing session pending должна оставаться существующей анонимной и не быть отозвана явным
logout/rebind token invalidation. В Safari другая anonymous session допускается после обычного
`/auth/device`; cookie из PWA не переносится. Завершение POST `/api/v1/auth/register/confirm`
требует существующую текущую anonymous session и действующую issuing. Если current hash == issuing hash,
достаточно token+этой сессии; иначе требуется исходный регистрационный пароль. KDF для отличающейся
сессии по immutable snapshot hash выполняется вне TX; без пароля при действующем чужом
anonymous контексте — 428 `registration_password_required` без consume; внутри TX повторно сравнить pending id/hash,
email/expiry, current/issuing binding и токен под блокировками. При изменении snapshot отказать.

После всех проверок ОДНА TX атомарно consumes token, INSERT account(active, email,password_hash,
email_verified_at=clock_timestamp()), вызывает существующий linkSessionToAccount для CURRENT
session, удаляет pending и все его tokens. Уникальность активного email обеспечивается существующим
partial unique index. Конфликт/любой отказ откатывает ВСЕ изменения. Ответ 201 registration_complete;
только теперь успешная регистрация и authenticated me. Issuing сессия другого контекста не
авторизуется автоматически: исходная PWA читает me, видит ещё anonymous и предлагает обычный
вход; после входа verified=true. Таким образом ссылка не создаёт magic login ни в одном контексте.
Token одного pending не подтверждает existing account. Нет cookie — 401; чужой authenticated
контекст — 409; неверный token/password/snapshot — единый 410 без account existence details.
Повторный consume после успеха даёт 410 и не создаёт вторую identity/квоту.

### NFR-email-verification-1

Ни существующий verify, ни resend не пишет в free_trial_budget/free_trial_charge/scan_quota_counter,
не создаёт account/session, не изменяет tier, diary ownership или TG linkage. Завершение новой
регистрации вызывает существующий linkSessionToAccount ровно один раз после доказательств FR-11;
лимит и сумма ранее потраченного Free сохраняются. Создание обычной anonymous cookie не даёт
дополнительных попыток при последующем объединении известных сессий. Старый email
не становится verified без успешного потребления токена. Все запросы используют параметры SQL.

### NFR-email-verification-2

Очистка token: только used/expired старше 7 суток, <=100 строк/транзакцию, SKIP LOCKED;
pending challenges с password_hash удаляются при expiry 24h (и cascade tokens), <=100/тик;
admission: старше часа, <=100 строк/транзакцию. Очистка перед выдачей отдельно от account locks
и периодически раз в час в api; capacity fail-closed даже если cleanup отстал.
Эразура удаляет личные snapshots сразу, вне обычного retention. Оставшиеся HMAC admission
ограничены TTL и не восстанавливают личность; полная очистка отработавших admissions после остановки
сервиса выполняется на следующем старте/тикe, не обещается при выключенной БД.

### NFR-email-verification-3

Новая auth-страница не имеет сторонних scripts/analytics, server fetch статуса не кэшируется,
me и verification routes исключены из service-worker/offline cache. Если SW ещё не существует,
не добавлять его только для этой фичи; тест фиксирует отсутствие регистрации/cache routes.
Token cleanup синхронный и устойчив к React StrictMode double effects. Основные touch targets >=44px,
проверяем ширины 320/375/1280px и keyboard focus. Физический iPhone — отдельный release proof.

## User stories и именованные BDD

### US-001

Как владелец email-аккаунта, хочу отправить и подтвердить почту, чтобы приложение знало, что адрес мой.

- **SC-US-001-1 — Регистрация без ложного verified.** Given новый или старый email; When register/login/me;
  Then новый pending не создаёт account/binding до confirm; legacy email_verified=false и прежние права доступны; disabled не записывает pending/account.
- **SC-US-001-2 — Допущенная выдача.** Given active email/account/session; When send {}; Then digest-only
  token на 24h и admission зафиксированы, accepted возвращает 202, ни одна квота/личность не изменена.
- **SC-US-001-3 — Подтверждение.** Given свежий token и обе связки с тем же account; When явный confirm;
  Then token потреблён и verified записан атомарно, me возвращает true, сессия не создаётся.
- **SC-US-001-5 — Обязательная регистрация.** Given enabled register и два cookie-контекста; When письмо открыто
  и token+issuing cookie либо token+исходный пароль в другом контексте подтверждены; Then account создаётся ровно один раз после proof, CURRENT
  session связывается, сумма Free не пополняется; issuing другая PWA требует обычный login.
- **SC-US-001-6 — Pending нельзя обойти.** Given незавершённый pending или replaced challenge; When password login,
  чужой authenticated context либо старый token/password; Then аккаунт/полномочия не создаются, generic login
  отказывает, повторная регистрация допускается по лимитам, гонка email даёт не более одного account.
- **SC-US-001-4 — Отказ провайдера.** Given 4xx/5xx, timeout, malformed 2xx или failure фиксации;
  When send; Then failed/unknown без обещания доставки и без verified, повтор только после лимита.

### US-002

Как пользователь, хочу, чтобы чужие и старые ссылки не меняли мой аккаунт и мой бюджет.

- **SC-US-002-1 — Гонка и устаревшие токены.** Given один token, два concurrent confirm или expiry/resend;
  When consume; Then максимум один commit, остальные 410; resending атомарно делает старую ссылку недействительной.
- **SC-US-002-2 — Отзыв и повторный вход.** Given issuing logout/rebind, удаление либо stale email;
  When старый token предъявлен после повторного login; Then 410 и нет восстановления полномочий;
  withdraw_consent сохраняет verified. Confirm versus erase/logout сериализуется без deadlock.
- **SC-US-002-3 — Чужой аккаунт и обход auth.** Given нет cookie, account B либо поддельный account_id/email;
  When send/confirm; Then 401/410/422 соответственно, token A не меняет B, email не раскрывается.
- **SC-US-002-4 — Флуд и инъекция.** Given 20 simultaneous sends, blocked/missing Origin, oversized/invalid
  JSON, SQL/XSS/CRLF в token/return; When запросы идут через реальные hooks; Then не больше одного
  admission/email/60s, 5/30/5 hourly, strict rejection до сети/DB мутаций, данные не исполняются.

### US-003

Как пользователь PWA, хочу подтвердить адрес из почты и вернуться к работе даже с другой Safari-сессией.

- **SC-US-003-1 — Другой cookie-контекст.** Given existing token открыт без PWA cookie; When логин того же account
  в открытой форме и confirm при действующей issuing; Then подтверждено; возврат PWA через focus/me
  показывает true. Для новой регистрации token+issuing cookie либо token+пароль создают account только в consuming контексте;
  исходная PWA остаётся anonymous до обычного login, после него видит verified=true. При issuing logout/expiry токена есть путь запросить новое письмо.
- **SC-US-003-2 — Безопасный fragment и продолжение.** Given fragment и вредоносный return; When mount;
  Then fragment удалён до первого async, token только в памяти, переход только /settings и без Telegram.
- **SC-US-003-3 — Offline и обновление.** Given offline/reload/double mount/временный сбой me;
  When форма открыта или PWA возвращается; Then видимая ошибка/повтор, verified не придуман,
  новая ссылка после потери токена, без второго запроса из-за StrictMode.

### US-004

Как владелец сервиса, хочу управлять отправкой явно, чтобы тест/отсутствие ключа не выдавались за доставку.

- **SC-US-004-1 — Матрица конфигурации.** Given missing/empty/invalid env или explicit disabled/test/resend;
  When load/send; Then invalid refuses startup; disabled 503; test reserved-only capture и ноль сети;
  resend требует отдельные поля, key только api.
- **SC-US-004-2 — Cache и журналы.** Given markers в token/password/key/provider body; When success/error/429/413;
  Then markers отсутствуют в журналах/bundle/cache/storage/analytics, страница и API no-store/no-referrer.
- **SC-US-004-3 — Очистка и ёмкость.** Given expired/used/admission>TTL и 10k capacity; When cleanup/send;
  Then batch<=100, новые ещё действующие записи сохраняются, заполненность отказывает атомарно.

## Приёмка и связь backlog

### AC-email-verification-1

Backlog AC-EMAIL-1 уточнён владельцем: SC-US-001-1, SC-US-001-5, SC-US-001-6 —
новый register только pending и обязательная проверка; legacy login не становится новым gate.

### AC-email-verification-2

Backlog AC-EMAIL-2: SC-US-001-2, SC-US-001-3, SC-US-001-5 — допущенная выдача и атомарный confirm того же account.

### AC-email-verification-3

Backlog AC-EMAIL-3: SC-US-002-1 — replay/expiry/resend и concurrent consume дают максимум один успех.

### AC-email-verification-4

Backlog AC-EMAIL-4: SC-US-001-4 — accepted/failed/unknown; network вне transaction, 8s bound.

### AC-email-verification-5

Backlog AC-EMAIL-5: SC-US-002-3, SC-US-002-4, SC-US-004-3 — auth/origin/strict input/rate/capacity.

### AC-email-verification-6

Backlog AC-EMAIL-6: SC-US-003-2 — fragment до async, fixed internal return, без TG redirect.

### AC-email-verification-7

Backlog AC-EMAIL-7: SC-US-001-1, SC-US-002-3 — legacy NULL, нет merge/TG inference/новой Free-квоты.

### AC-email-verification-8

Backlog AC-EMAIL-8: SC-US-003-1, SC-US-003-3 — безопасный login и refresh PWA;
эмуляция и реальный iPhone отмечаются раздельно, физическая приёмка пока не выполнена.

### AC-email-verification-9

Backlog AC-EMAIL-9: SC-US-002-2 — logout/rebind/erase отзывают старые полномочия, anonymous path доступен.

### AC-email-verification-10

Backlog AC-EMAIL-10: SC-US-004-1, SC-US-004-2 — секрет api-only, отсутствие persistent token/cache/log leaks.
