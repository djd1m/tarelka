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

### Requirement: Остаток внутри приложения и нейтральный OS push

Приложение SHALL показывать свежий free_trial/tier из auth/me, сохраняя lifetime10, неизвестный
остаток и Pro; OS copy/payload не содержат health/budget/personality и не требуют diary reading.

#### Scenario: SC-PWAR-3 Бюджет и вопрос после открытия

- **GIVEN** remaining3/null/0 или Pro
- **WHEN** пользователь возвращается через напоминание
- **THEN** auth/me проверяется заново перед отображением остатка/вопроса
- **AND** OS содержит только code-owned нейтральный текст без остатка/фото/еды/ккал/аккаунта

### Requirement: Единственная привязка и атомарный отзыв

Сервер SHALL авторизовать текущую установку cookie+session, держать одну active привязку на
контейнер/endpoint и отзывать generation/secret/queued до identity change, consent withdrawal или erase.

#### Scenario: SC-PWAR-4 Смена личности против допуска

- **GIVEN** анонимная/A установка и параллельный claim/logout/loginB/registration confirm/erase
- **WHEN** победитель коммитит по global-budget-first lock order
- **THEN** старый queued/leased не отправляет, чужой UUID даёт404 и новый opt-in явный
- **AND** уже допущенный network/OS push не обещается отозвать, остаётся нейтральным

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

#### Scenario: SC-PWAR-7 Подмена адреса и старое окно

- **GIVEN** payload external/javascript URL или старое окно B
- **WHEN** пользователь нажимает push
- **THEN** цель только fixed same-origin entry, старый UI очищен и текущий actor проверен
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
