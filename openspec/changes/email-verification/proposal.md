# Change: обязательная регистрационная проверка почты через Resend

## Why

Email-регистрация сейчас сразу создаёт active account и переносит анонимные данные без доказательства
владения адресом. Владелец уточнил: новая регистрация завершается только после проверки почты.
Нужны отдельный pending challenge и честный disabled режим до настройки sending domain.

## What Changes

- Новая регистрация возвращает verification_required202, создаёт только pending challenge и письмо;
  account/привязка/перенос данных появляются атомарно после explicit подтверждения.
- Same issuing anonymous cookie + token достаточны; другой anonymous контекст требует исходный пароль.
  Existing email/TG login и анонимные возможности сохраняются. Старые email не считаются verified.
- Existing account получает отдельную optional verification с sameaccount current+issuing проверками;
  не вводятся новые gates платежей/функций для existing аккаунтов.
- Digest-only32byte tokens,24h, одноразовое потребление, атомарный resend, logout/rebind/erase revocation,
  PostgreSQL admission60s/5email/30IP/5pair и bounded capacity/cleanup.
- API-only disabled|test|resend, Resend HTTPS, accepted/failed/unknown; network вне transaction,
  fixed fragment links и no-store/no-referrer, safe PWA/Safari flow.

## Impact

Affected capability: email-verification (new). Affected implementation: API auth/session/link/erase,
additive migration, API env/compose wiring, web settings and fixed confirmation pages, tests.
Shared manifests/compose/migration slot — integration owner. Детальный FR/SC/AC контракт:
`docs/features/email-verification/01_specification.md`, алгоритмы/архитектура/угрозы — соседние роли.

Не входит: password reset, email-change API, magic login, SMTP, billing gates, support, реальные письма
и DNS mutations. Sending domain владельца не настроен: реализация и тесты идут в disabled/test,
включение resend требует handoff из03_architecture. Это предложение, не feature done.
