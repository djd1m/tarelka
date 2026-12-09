# Решения runtime PLAN

Источник детального контракта: `docs/features/pwa-reminders-runtime/02_pseudocode.md` и
`03_architecture.md`. Стадия intent PLAN revision; исторические b4dcf260/7a9b3e8 frozen, свежая независимая валидация pending.
Ни одна описанная таблица/route/worker не создана.

## Context and Goals

Historical caller source `ede56e05eddf29b82c282a421b91cd9b8caf6054` (frontend dbda23f);
R0 freezes actual final main after new intent validation, root checkpoint03a3794 observed,
первый PLAN был на312544a: manifest/PNG есть, auth/me отдаёт lifetime10 и tier; logout меняет account_id при
сохранённой cookie; central link helper общий email/Telegram; erasure/quota держат budget lock
первым. Новый email frontend ещё интегрируется. Цель — закончить runtime по небольшим единицам
после независимого VALIDATE, без преждевременной активации.

## Decisions

1. Новый runtime slug сохраняет frozen design validation с прежним scope. Все пять SPARC ролей
   имеют содержательные контракты,10SC, source audit и план проверок.
2. Существующий брендовый icon192/512 и touch180; инструкции Home Screen/Share/Safari26.
   Нельзя знать все установки; browser event и standalone только наблюдаемые текущие факты.
3. Native permission только в прямом enable gesture после подготовки capability/SW и явно
   выбранных категорий/часов/зоны. По умолчанию off, root установка и почта независимы.
4. OS задаёт selected lunch/dinner вопрос; show_remaining/defaultfalse после visible truthful
   preview разрешает actual Free0..10 snapshot. Sender read-only canonical budget под admission locks,
   no ensureTrialBudget/allocate/merge/debit/diary. Pro/unknown без числа; copy code-owned Russian.
   Нет health/имени/фото/account ID/provider text; после click fresh auth/me, count snapshot не live.
5. Один active binding на browser/SW-контейнер и endpoint: server install-cookie + n4_session,
   не UUID/body/focus. Изменение identity атомарно отзывает generation/секрет/будущую очередь;
   admit-first sending может закончить ранее согласованный meal/optional quota snapshot и не ретраится после неоднозначного сбоя.
6. API-hosted bounded loop, PostgreSQL outbox и real WebPush request builder + constrained HTTPS.
   Global budget advisory lock→accounts→sessions→installations→prefs/schedules→dispatch→receipt;
   сеть только после commit. Это будущий порядок после R3 caller audit/refactor, не готовое
   свойство central hook: email store сейчас sessions-by-hash→new account, email login target-account
   first, Telegram browser challenge locks→finish.03 перечисляет creation exception/actual callers;
   R3 сохраняет proof/replay/challenge/budget/rollback. Global gate уже сериализует identity paths,
   нынешний deadlock не утверждается. Седьмой сервис/ключ у recognizer не нужен.
7. Строгий public static allowlist, private deny до cache lookup/write, navigation/RSC/API/photo
   network-only. Offline page static, update ждёт обычного reload, rollback служит kill `/sw.js`.
8. Disabled по умолчанию; live требует полные VAPID/keyring/subject и непустое selected subset
   code-owned `webpush-providers-20261209-v1`: exact web.push.apple.com, fcm.googleapis.com,
   updates.push.services.mozilla.com, primary evidence/Apple namespace-subset limits в03.
   N4_PUSH_ALLOWED_HOSTS только выбирает, не расширяет registry. Unknown/unmapped/missing/empty/
   wildcard policy/selection отказывает live startup/capability. Реальный sender CODE сохраняется;
   QA local fixture constructor только injected+NODE_ENV=test, без env/live bypass. AC9-N1
   public example.com даже env-listed→0requests; AC9-P1 recognized exact policy positive без egress.
9. TTL15мин, batch50/tick60с/concurrency4/deadline10с; максимум3 попытки только explicit429 или
   proven pre-send failure, ambiguous→unknown no retry.90д idle endpoint,30д tombstone/dispatch,
   24ч bounded receipts, erasure удаляет сразу до existing72h deadline.20h cooldown per installation+
   category;2distinct first admissions per installation+UTC-day. Retry сохраняет original admitted_at
   и original admission day, не считает второй admission и не обновляет cooldown retry-time.

## Risks / Trade-offs

Сериализация общим бюджетным локом требует измерения, но сохраняет текущий порядок auth/quota.
Crash между sending commit и network может потерять напоминание; это осознанная цена отсутствия
повторов, а не exactly-once обещание. OS/provider delivery не гарантированы в выбранную минуту.
Root owns03a3794 pinned web-push3.6.7/@types3.6.4 and audit/builder checkpoint;
R0 preserves and verifies matching evidence on actual final main, not arbitrary master. Нет автоматического переноса cookie
между Safari/PWA, и не предполагается обнаружение uninstall/denied в фоне.

## Migration and Rollback

R0 проверяет index на actual final main after fresh intent VALIDATE (historical ede56e05 audit):021 reserved PWA,022 payments;
collision требует coordinator reconciliation, не занимать022/не менять историю. До runtime VALIDATE
DDL не пишется, production DB не меняется. Релиз кода стартует disabled. При откате первым
отключается sender, queued/leased пропускаются, sending не переотправляются; kill worker по тому
же URL очищает только own public caches. Schema down не выполняется автоматически.

## Open gates

Independent runtime VALIDATE, final source/email rebase, dependency integrity/audit, full code
implementation/tests/review. Live keys/subject/keyring/endpoint reachability/physical device opt-in
и фактическая доставка — отдельная A1 activation; отсутствие домена почты блокирует email,
но не anonymous install или написание кода sender. Никакая строка не означает отправку.

## Intent correction and fresh validation gate

Original request explicitly asks meal questions and free-photo remainder in push. Neutral-only
runtime restriction removed; frozen design/prototype/validation reports stay unchanged. Prior READY
7a9b3e8 (main011c49c) applies only to old a07971bd…; fresh independent VALIDATE required before code.
Typed≤512byte payload v1/event_id/expiry/category=lunch|dinner/optional free_remaining0..10; SW only
code-owned Russian question/pluralization, never arbitrary title/body/URL/actions. Exact contract02.
Read-only canonical budget snapshot under actor/global admission locks; no quota writes/ensureTrialBudget.
Revoke-first0network; admit-first may finish previously consented snapshot within fixed15min, click fresh.
Preserve provider code universe/env subset/AC9 controls, immutable admission accounting and R3money/FK
barrier audit; host-only policy does not prove same-host Google/preprod path exclusion. R0 freezes
actual final main after fresh VALIDATE, preserving root-owned03a3794 dependency manifest/audit evidence.
