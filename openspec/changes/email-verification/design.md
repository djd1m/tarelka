# Design: email verification

## Context

Tarelka8080cd3, Node22/Fastify/PostgreSQL/Next15. Исследован Clipmkr d35c15b по исходникам;
Resend primary docs открыты2026-12-09. Полное evidence и config/DNS handoff:
`docs/features/email-verification/03_architecture.md`.

## Decisions

1. Mandatory new registration использует pending_email_registration, не active account с несколькими
   пропущенными guards. До доказательства нет account/login/merge; disabled отказывает до записи.
2. Pending final consume+unique account INSERT+existing linkSessionToAccount+pending delete — одна TX.
   Token+original anonymous cookie либо token+registration password в другом anonymous context;
   password KDF вне TX с immutable snapshot recheck. Другой issuing PWA входит обычным login.
3. Legacy account verification требует cookie sameaccount и продолжающуюся issuing связь. У Tarelka
   нет sessionexpires/revoked columns donor: их не выдумываем, permanently revoke tokens при detach/rebind.
4. Lock order: lockScanBudget FIRST → sorted admission advisory locks if issuance → account/pending →
   sorted current/issuing session hashes → tokens. Это reuse existing synchronization, не новый budget.
5. Mail API-only fixed endpoint;8s/16KiB/4inflight; accepted толькоvalidid; нет rawtoken outbox/automaticretry.
   Неизвестный результат не равен доставке, принятыйproviderid не доказывает mailboxreceipt.
6. Два fixed paths: /auth/confirm-registration и /auth/verify-email; fragment очищается доasync,
   in-memory only, explicitclick; return/settings; no-store/no-referrer и безanalytics на этихстраницах.
7. Canonical env: N4_MAIL_MODE,N4_MAIL_FROM,N4_RESEND_API_KEY,N4_EMAIL_ABUSE_HMAC_KEY, existingAPP_ORIGIN.
   Initialdeployment explicitdisabled, productiontestforbidden, secrets onlyapi. Missingmode startuprefusal.

## Risks / Tradeoffs

- Global budget advisory lock добавляет contention, но DB части короткие, KDF/network снаружи.
- Issuing-session loss/rebind требует новой выдачи; unrelatedcontextнеполучаетmagiclogin.
- Pending can be replaced under admission controls; старыйtoken/passwordproofстановитсянедействительным.
- Послеcrash токен только впришедшемписьме; UI предлагает ограниченныйповтор вместоhiddenqueue.
- ФизическийiPhone/maildelivery и ownerdomain readiness — отдельные невыполненные proofs.

## Migration / Rollback

Аддитивная миграция, старые verified=NULL; нумерацияintegrationowner. Token FK subject XOR,
partialuniqueactiveemail сохранён. Rollback переводит mail вdisabled и сохраняет mandatory registration
boundary; старыйregister201безproof возвращатьнельзя. Existinglogin/TG/anonymous остаютсяработать.
