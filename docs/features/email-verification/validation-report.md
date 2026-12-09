# Requirements Testability Analysis
Spec revision: sha256:1237bd8496215f9a86a7615840111cde45d14d6d932d0020c5615de3ecef91ad

Дата: 2026-12-09. Проверка PLAN автором по requirements-validator; независимое runtime/code review
ещё не выполнено. Scope: feature email-verification, mandatory pending registration, explicit disabled.

## Summary

- Stories analyzed: 4; FR:11; NFR:3; AC:10; named scenarios:16.
- Average base score:91/100; security bonus:+5 отдельно, итог96/100.
- Blocked by author rubric:0; author self-check READY for disabled/test design.
- Independent VALIDATE is PENDING: этот отчёт не закрывает независимый gate и не разрешает
  пропустить проверку финальной спецификации другим reviewer перед кодом. Координатор организует её.
- Внешние caveats: owner sending domain не настроен, live mailbox и физический iPhone не проверены.
  Они не превращают disabled/test разработку в blocker; live readiness не объявляется READY.
- Прямое уточнение владельца отменяет исходное optional-only толкование новой регистрации:
  pending не account, disabled register не записывает identity. Legacy login не получает новый gate.

## Results

| Story | Title | INVEST | SMART | Quality | Base | Security | Score | Status |
|---|---|---|---|---|---|---|---|---|
| US-001 | Mandatory registration + existing verification | 42/50 | 30/30 | 20/20 | 92 | +5 | 97 | READY |
| US-002 | Ownership, replay, revocation and flood | 42/50 | 30/30 | 20/20 | 92 | +5 | 97 | READY |
| US-003 | Safari/PWA safe continuation | 38/50 | 30/30 | 20/20 | 88 | +5 | 93 | READY with physical QA limit |
| US-004 | Honest configuration, delivery and privacy | 42/50 | 30/30 | 20/20 | 92 | +5 | 97 | READY |

INVEST scoring weights: I8,N8,V10,E8,S8,T8. I=0 у всех четырёх: истории делят auth/schema/config seams
и требуют согласованной интеграции, а не автономных выпусков. N8,V10,S8,T8 у всех; E8 кроме US-003 E4:
оценка physical iPhone зависит от доступа к устройству. SMART: S6,M8,A6,R5,T5; условия времени/границ:
24h expiry,60s/rolling hour,8s timeout, synchronous fragment removal и refresh при return.
Quality: Traceability10 подтверждена таблицей ниже, Completeness10 — happy/error/edge/security SC.
Security bonus +5 основан на явных auth/owner/origin/rate/storage/token constraints, не на оценке стиля.
Growth seed rows: not applicable (задача auth, growth evidence не переносится и не изобретается).

## Criterion scenarios

| Criterion | Scenario |
|---|---|
| AC-email-verification-1 | SC-US-001-1 Регистрация без ложного verified; SC-US-001-5 Обязательная регистрация; SC-US-001-6 Pending нельзя обойти |
| AC-email-verification-2 | SC-US-001-2 Допущенная выдача; SC-US-001-3 Подтверждение; SC-US-001-5 Обязательная регистрация |
| AC-email-verification-3 | SC-US-002-1 Гонка и устаревшие токены |
| AC-email-verification-4 | SC-US-001-4 Отказ провайдера |
| AC-email-verification-5 | SC-US-002-3 Чужой аккаунт и обход auth; SC-US-002-4 Флуд и инъекция; SC-US-004-3 Очистка и ёмкость |
| AC-email-verification-6 | SC-US-003-2 Безопасный fragment и продолжение |
| AC-email-verification-7 | SC-US-001-1 Регистрация без ложного verified; SC-US-002-3 Чужой аккаунт и обход auth |
| AC-email-verification-8 | SC-US-003-1 Другой cookie-контекст; SC-US-003-3 Offline и обновление |
| AC-email-verification-9 | SC-US-002-2 Отзыв и повторный вход |
| AC-email-verification-10 | SC-US-004-1 Матрица конфигурации; SC-US-004-2 Cache и журналы |

## Blocking floor evidence

Ни Testable, ни Completeness, ни Traceability не оцениваются без артефакта. Цитаты из
01_specification.md (байтовая ревизия выше) и связанные error/edge scenarios:

- US-001, AC-email-verification-1: «новый register только pending и обязательная проверка; legacy login не становится новым gate.»
  SC-US-001-1/5/6 задают disabled no-write, proof, bypass и concurrent unique email;
  AC2/4 добавляют успешную выдачу/consume и network failure.
- US-002, AC-email-verification-3: «replay/expiry/resend и concurrent consume дают максимум один успех.»
  SC-US-002-1/2/3/4 покрывают happy ownership, replay, logout/relogin, wrong-owner, injection и rate.
- US-003, AC-email-verification-8: «безопасный login и refresh PWA»;
  «эмуляция и реальный iPhone отмечаются раздельно, физическая приёмка пока не выполнена.»
  SC-US-003-1/2/3 задают success, other-context proof, malicious return, offline/reload и revoked issuer.
- US-004, AC-email-verification-10: «секрет api-only, отсутствие persistent token/cache/log leaks.»
  SC-US-004-1/2/3 задают valid/absent/empty/invalid config, marker leak checks и capacity boundaries.

Traceability для всех историй: эта таблица `## Criterion scenarios`; все10AC названы, нет orphan AC.
Это подтверждает тестируемость контракта, не существование runtime tests и не прохождение тестов.

## Security BDD and external feasibility

Mandatory auth bypass: SC-US-001-6 и SC-US-002-3. Injection: SC-US-002-4/003-2. Cross-account:
SC-US-002-3. Rate/brute-force: SC-US-002-4. Revocation/concurrent race: SC-US-002-1/2.
Порядок guards указан в FR-10 и02_pseudocode; SQL параметры, no-store/referrer, digest-only/HMAC
разделены. Token alone в другой pending session даёт428, а не magic login.

Четыре provider capabilities CONFIRMED по открытым первичным Resend pages, цитаты/даты в
03_architecture External Dependencies. Конкретный owner domain UNREADY (владелец сообщил отсутствие
настройки); никакая production-доставка на его основе не объявляется готовой.

## Decisions and residual risks

- Legacy аккаунты не backfill verified; status active/erasing/erased не расширяется pending enum.
- Mandatory pending completion создает account только после proof; same issuing cookie или original
  password в другом anonymous context. Issuing другой PWA потом обычный login, без переноса cookie.
- Existing device_session не имеет server auth-expiry columns; не используем anonymous diary expiry.
  Permanent token revocation при logout/rebind плюс24h token TTL, no new global auth lifetime.
- lockScanBudget FIRST reuse консервативен; network/KDF вне TX, contention подлежит проверке в runtime.
- Physical iPhone и mailbox delivery пока unknown; follow-up receipt обязательно отличает эти ограничения
  от зелёных synthetic/desktop checks. Password reset исключён, как и новый платежный gate.

## Checks

Mechanical traceability и strict OpenSpec результаты фиксируются PLAN receipt на точной ревизии.
Runtime completion gate намеренно остаётся непройденным;05_completion содержит только план.
