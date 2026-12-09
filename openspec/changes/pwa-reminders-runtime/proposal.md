# PWA runtime: установка, выбранное расписание и настоящий sender CODE

Статус: **runtime intent PLAN revision; свежая независимая валидация pending до кода**. Этот change не даёт
статуса READY, не создаёт SW/routes/миграции и не активирует настоящие уведомления.

## Why

Design-stage CJM/мокапы уже описывают установку и opt-in, но проверенная final email-integrated база ede56e05 (первый PLAN исследовал312544a) не имеет
runtime WebPush/SW-подписок/расписания. Владелец запросил план оставшейся PWA-функции отдельно
от четырёх текущих исправлений и email frontend. Требуется dispatchable план с точными API,
хранением, личностью, блокировками и sender, который можно реализовать и проверить без отправки
реальным пользователям. Анонимная установка и отдельная email-проверка сохраняются.

## What Changes

- Новый пятидокументный SPARC runtime-план `docs/features/pwa-reminders-runtime` с десятью AC.
- Public-only SW, iPhone Home Screen инструкции и существующая иконка с touch icon.
- Необязательные selected OS meal вопросы/time/zone/quiet/pause, truthful preview и отдельный
  show_remaining/defaultfalse для actual Free snapshot в OS; обычный in-app остаток сохранён.
- Cookie-scoped установка, защищённый API, generation-based отзыв во всех identity/erase путях.
- Ограниченные DB очередь/ретраи/очистка и настоящий WebPush sender CODE в существующем api.
- Code readiness отделяется от live activation: disabled по умолчанию, без реальных VAPID/ключей,
  native permission/provider calls/сообщений/почты/production изменений на этапе PLAN/QA.

## Capabilities

### New Capabilities

- `pwa-runtime`: реализуемый серверно-клиентский контур для последующих IMPLEMENT/REVIEW.

### Modified Capabilities

Нет реализованных capabilities, изменённых этим docs-only планом. Исходный `pwa` change
остаётся историей design-stage с собственной проверкой и не закрывает runtime AC.

## Impact

Будущая реализация затрагивает существующие web/api/db/erasure/auth seams, но не добавляет
седьмой сервис, не меняет lifetime10, rates, цены, партнёрскую атрибуцию или email-proof правило.
Отправитель использует приватные ключи только в api, frontend получает public key только при
полной capability config. До независимого VALIDATE продуктовый код не пишется. См. unit R0–R7
и отдельный A1 в `05_completion.md`. Внешняя доставка и физический iPhone остаются непроверенными.

Historical correction audit: `ede56e05eddf29b82c282a421b91cd9b8caf6054`; actual R0 freeze latest main after fresh intent VALIDATE; PWA migration021, payments022.
Frozen report b4dcf260 на старом hash не изменяется. RV-PWAR-01: env выбирает только непустое
подмножество versioned code-owned exact-provider policy, не создаёт allowlist; RV-PWAR-02:20h
per installation+category/2 distinct events per installation+UTC-day и immutable original admission
on retry; RV-PWAR-03: R3 реально refactor email store/login/оба Telegram callers перед hook.

## Scope relationship

Замороженные design spec/validation сохраняются без изменения. Design READY относится к
предложению/CJM, а не к этой спецификации. Новый runtime контракт делает explicit решения:
selected OS meal question + explicitly opted-in service-quota snapshot без health/identity, фиксированная цель, сроки90д/30д/24ч, admission locks,
ambiguous send без resend, отдельный live gate. Здесь не объявляется чужая runtime валидация.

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
