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

## EV-V1 implementation correction: two Pages Router document shells

Observed App Router production HTML places asynchronous framework scripts before a normal layout
head script. Only the two fixed confirmation URLs therefore use a dedicated Next Pages document with
native synchronous nonce bootstrap before framework scripts. The shared React confirmation screen
and controlled settings/invitation credential form remain reused. Page wrapper imports existing global
CSS/local fonts/footer; AppRoot is unchanged and is structurally absent from confirmation pages, so
Telegram SDK/autologin are excluded without weakening CSP. Recognized encoded aliases redirect to the fixed canonical Pages path at the existing configured
HTTPS APP_ORIGIN, never proxy-internal host/port or arbitrary return input. Location contains no token
or query; browser retains the original fragment until the protected document clears it. Both SSR routes set private,no-store
and no-referrer. No new public proof URLs, token query/props/storage or arbitrary return target exist.

Registration202 is pending everywhere, with explicit manual retry and unavailable mode; account and
verified UI require actual proof plus me. Focus/visibility/auth-lifecycle reads use existing tokenless
notifications. Privacy callbacks invalidate local actor generations across auth changes while retaining
the sent DELETE lock; explicit checked logout after accepted erasure permits anonymous continuation
and preserves the72-hour deletion notice. These are bounded recoveries of the existing contract;
physical iPhone and live mailbox/domain activation remain unperformed.

### Final-review inactive-binding recovery

An unauthenticated `me` may include optional boolean `session_reset_required:true` when its cookie
still binds an inactive account. Settings/invitation then retain explicit checked logout across reload;
no account identifier/status or automatic detach is exposed. Anonymous recovery requires fresh `me`
with `authenticated:false` and no reset flag, preserving erasure and lifetime budget. This closes the
independently reproduced EV-FR-1 reload gap without changing email-proof or migration contracts.
