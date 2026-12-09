# PWA runtime

## Purpose

Определить будущий проверяемый runtime установки, необязательных локальных напоминаний,
приватной подписки и настоящего WebPush sender CODE. PLAN авторизован; независимый runtime
VALIDATE old revision дал frozen NEEDS WORK b4dcf260; новая независимая ревалидация/IMPLEMENT/REVIEW pending. Подробные десять SC находятся в отдельной SPARC spec.

## ADDED Requirements

### Requirement: Анонимная честная установка

Приложение SHALL показывать реальные install возможности, iPhone Share/Home Screen инструкции
и существующую узнаваемую иконку, не требуя email и не обещая полного обнаружения установки.

#### Scenario: SC-PWAR-1 Установка и текущий контекст

- **GIVEN** Safari, standalone, Android browser или Telegram WebView без аккаунта
- **WHEN** пользователь выбирает установку
- **THEN** видна реальная инструкция/prompt только при capability и доступно продолжить анонимно
- **AND** click не устанавливает ложный installed=true и не переносит Safari identity автоматически

### Requirement: Явно выбранное разрешение и расписание

Приложение SHALL запрашивать native permission только в прямом enable gesture после явного
выбора категорий/времени/видимой IANA-зоны и готового SW/capability. Mount/denied/disabled не дают opt-in.

#### Scenario: SC-PWAR-2 Необязательное включение

- **GIVEN** permission default/denied/granted/unsupported или sender disabled
- **WHEN** открыт экран и затем явно подтверждены choices
- **THEN** mount не вызывает native prompt и enabled требует server-confirmed current subscription
- **AND** пропуск/отказ сохраняет приложение доступным

### Requirement: Выбранный OS вопрос и optional quota snapshot

Приложение SHALL задавать выбранный meal вопрос в OS и добавлять actual Free snapshot только
при явном show_remaining opt-in после truthful preview. Sender читает canonical budget read-only
при admission, без ensureTrialBudget/создания/слияния/дебита. Health/identity/provider text запрещены;
Pro/unknown без числа, lifetime10 сохранён, click заново проверяет auth/me.

#### Scenario: SC-PWAR-3 OS вопрос и явно выбранный остаток

- **GIVEN** lunch/dinner, show_remaining=false/true и actual Free3/null/0 либо Pro
- **WHEN** до enable показан preview и admission формирует push
- **THEN** OS задаёт выбранный вопрос; integer0..10 только при opt-in+достоверном Free snapshot, no health/identity
- **AND** preview actual auth/me либо без числа, без silent demo3/10 и native prompt;0не обещает free analyse, Pro без Free upsell
- **AND** snapshot может измениться до доставки; click обновляет auth/me, обычный Free индикатор не скрывается

### Requirement: Единственная привязка и атомарный отзыв

Сервер SHALL авторизовать текущую установку cookie+session, держать одну active привязку на
контейнер/endpoint и отзывать generation/secret/queued до identity change, consent withdrawal или erase.

#### Scenario: SC-PWAR-4 Смена личности против допуска

- **GIVEN** анонимная/A установка и параллельный claim/logout/loginB/registration confirm/erase
- **WHEN** победитель коммитит по global-budget-first lock order
- **THEN** старый queued/leased не отправляет, чужой UUID даёт404 и новый opt-in явный
- **AND** revoke-first даёт0requests; admit-first bounded ранее согласованный meal/optional quota snapshot может закончиться, без health/identity, без обещания отзыва ОС

### Requirement: Ограниченная локальная очередь без catch-up дублей

Сервер SHALL учитывать текущие выбранные часы/зону/quiet/pause, DST gap skip/fold first,
expiry15мин, dedup вне generation/version,20h per installation+category cooldown и2 distinct
admissions per installation+UTC-day. Retry сохраняет first admitted_at/его UTC-day, без второго
count или изменения category cooldown на время retry.

#### Scenario: SC-PWAR-5 DST редактирование и параллельные workers

- **GIVEN** изменённая зона/время или два воркера
- **WHEN** due наступил в gap/fold/quiet либо старше15мин
- **THEN** действует актуальная версия и уникальный local_date, без catch-up и новых дублей
- **AND** московская дата дневника не меняется

### Requirement: Настоящий sender с выключенной по умолчанию доставкой

Приложение SHALL реализовать настоящий encrypted WebPush sender CODE в api с disabled/live,
versioned code-owned exact provider policy и env subset-only,10s total deadline и bounded retry.
Unknown/unmapped/missing/empty policy отказывает startup/capability. Fixture constructor доступен
только injected+NODE_ENV=test, без live/env bypass.

#### Scenario: SC-PWAR-6 Отказ и неоднозначный handoff

- **GIVEN** disabled/live-invalid либо localTLS fixture202/429/404/410/401/timeout
- **WHEN** sender выполняет допуск или падает после sending commit
- **THEN** disabled имеет0 egress, live-invalid отказывает при старте, retry≤3 только explicit429/proven pre-send
- **AND** ambiguous отправка terminal unknown без resend,404/410 retire, provider accepted не equals delivered
- **AND** retry сохраняет original admitted_at/его UTC admission day и не создаёт второй admission
- **AND** code policy webpush-providers-20261209-v1 признаёт только exact web.push.apple.com, fcm.googleapis.com, updates.push.services.mozilla.com с primary provenance/Apple limits в03
- **AND** env выбирает непустое подмножество, wildcard/новые hosts не добавляет; separate DNS pin/no redirect сохраняются

### Requirement: Безопасный фиксированный возврат

SW SHALL использовать только code-owned APP_ORIGIN/?reminder=1, игнорируя payload URL;
focus/navigate не подтверждает текущую личность и требует очищения памяти/нового auth/me.

#### Scenario: SC-PWAR-7 Typed payload подмена адреса и старое окно

- **GIVEN** payload external/javascript URL или старое окно B
- **WHEN** пользователь нажимает push
- **THEN** только closed v/event_id/expiry/category/lunch|dinner/optional integer0..10≤512bytes допускаются; SW builds Russian copy, arbitrary title/body/URL/actions reject
- **AND** expiry scheduled_at+15min, цель fixed same-origin entry, старый UI очищен и текущий actor проверен
- **AND** push не является токеном входа/источником бюджета

### Requirement: Только public static cache

SW SHALL применять точный build allowlist, private deny до lookup/write и network-only для
API/photos/auth/diary/settings/result/RSC/navigation/nonGET/cross-origin/query; offline статический.

#### Scenario: SC-PWAR-8 Приватные данные после смены пользователя и offline

- **GIVEN** A открыл private routes/photos и затем вышел, сеть пропала и открыл B
- **WHEN** CacheStorage inspected и SW обновлён
- **THEN** нет private response/URL/token, только allowlisted public assets и neutral offline page

### Requirement: Проверяемая trust boundary и ограниченное хранение

Сервер SHALL делать rate до parse, strict origin/cookie/schema/idempotency/ownership до write,
скрывать endpoint/keys/logs, wipe secrets при revoke, expire90d idle/30d tombstone/24h receipt и immediate erase.

#### Scenario: SC-PWAR-9 Подделка повтор и SSRF

- **GIVEN** cross-site/foreign/oversized/replayed request или private-IP/rebinding/redirect endpoint
- **WHEN** API/send обрабатывает запрос
- **THEN** запрещённая запись/egress не происходит, idempotency не возвращает чужой generation и secret не логируется
- **AND** AC9-N1 valid public HTTPS example.com вне code-owned universe отвергается даже env-listed с0DNS/HTTP requests
- **AND** AC9-P1 recognized exact updates.push.services.mozilla.com проходит pure policy positive без real provider contact
- **AND** private/mixed/mapped/rebinding DNS и redirect fixtures проверяются отдельно, hostname alone не авторизует сеть

#### Scenario: SC-PWAR-10 Уборка доступность и откат

- **GIVEN** null expiry,90d idle/revoke/erase или отключение sender/новая версия SW
- **WHEN** cleanup/rollback и UI320/375/1280px проверены
- **THEN** сроки хранения/немедленная erasure соблюдены, backlog не отправляется, killSW очищает own caches
- **AND** labels/focus/44px и denied/unsupported/offline выход доступны без ложного enabled

### Requirement: Scope provider authentication failures to the affected installation

The sender SHALL terminate a401/403 event and revoke only its matching installation
generation. It SHALL NOT disable other installations based on one endpoint response.
Independently invalid local configuration SHALL still refuse all send admissions.

#### Scenario: A foreign-key subscription cannot disable other installations
- **GIVEN** two consenting installations and a controlled response403 for one endpoint
- **WHEN** the sender processes that response
- **THEN** only the matching installation generation is revoked, its event is terminal, and the other installation remains eligible
- **AND** an independently invalid local configuration still admits zero sends
