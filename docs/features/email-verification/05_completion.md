# Подтверждение почты — implementation evidence

Spec revision: sha256:1237bd8496215f9a86a7615840111cde45d14d6d932d0020c5615de3ecef91ad
Дата: 2026-12-09. Авторские software checks выполнены; это не финальное независимое REVIEW и не
подтверждение production-доставки. Backend независимым follow-up принят отдельно на f1e479e.
Frontend и совместный кандидат передаются финальному независимому reviewer после seal.

## Реализовано

- Migration018, отдельный pending challenge без account/binding/merge до explicit proof; disabled
  отказывает до мутаций. Existing email/TG/anonymous и lifetime Free сохранены. Backend:27f0585,
  исправления encoded guards/delivery persistence/receipt grammar:f1e479e; report05c4c8d.
- Shared controlled credentials form различает registration202 и успешный login; settings и invitation
  показывают pending/check-mail, очищают пароль и допускают только явный ограниченный resend.
  Availabilityfalse блокирует сбор регистрации, legacy login/TG/anonymous остаются доступны.
- Два fixed URL используют dedicated Pages document: первый script — synchronous nonce bootstrap,
  token только в памяти, никакого AppRoot Telegram SDK/autologin. Encoded aliases идут к canonical
  path на configured HTTPS APP_ORIGIN без token/query/return в Location. Политика CSP не ослаблена.
- Same issuing cookie или пароль в другой anonymous session для pending; existing sameaccount login
  в mounted shared form и explicit confirm. Только живой me подтверждает статус; reload предлагает
  снова открыть письмо. Focus/visibility/auth-lifecycle refresh не повторяет мутации.
- Actor generation инвалидирует старый DELETE callback при auth change, сохраняя busy lock.
  После accepted erasure явный checked logout позволяет продолжить анонимно, удаление72h продолжается.

## Criterion coverage

Таблица — реальные файлы и дословные названия проверок, не план и не замена семантического review.
Все10 AC имеют программные проверки. Реальный iPhone и mailbox delivery остаются отдельными
невыполненными доказательствами; desktop/WebKit не объявляется физическим устройством.

| Criterion | Test file | Test title |
|---|---|---|
| AC-email-verification-1 | tests/integration/email-verification.test.ts | register202 creates pending only; token is digest-only; explicit same-cookie confirm creates account once |
| AC-email-verification-2 | tests/integration/email-verification.test.ts | foreign anonymous context requires original password and binds only that context with no Free refill |
| AC-email-verification-3 | tests/integration/email-verification.test.ts | admits exactly one of20 existing consumes and serializes revocation races |
| AC-email-verification-4 | tests/integration/email-backend-review-adversarial.test.ts | outcome write failure after accepted mail reports unknown, retaining a usable proof |
| AC-email-verification-5 | tests/integration/email-backend-review-adversarial.test.ts | encoded existing send and confirm reject foreign or missing Origin and invalid Content-Type |
| AC-email-verification-6 | tests/browser/email-verification.mjs | real settings202: no account until explicit same-cookie proof, memory-only/reload, verified me |
| AC-email-verification-7 | tests/integration/email-verification.test.ts | disabled registration refuses before any state change and preserves legacy login |
| AC-email-verification-8 | tests/browser/email-verification.mjs | real foreign-cookie password proof and original PWA ordinary login; encoded alias protected |
| AC-email-verification-9 | tests/browser/email-verification.mjs | post-erase explicit checked logout continues anonymously while72h erasure remains pending |
| AC-email-verification-10 | tests/integration/email-backend-review-adversarial.test.ts | encoded auth routes retain private no-store on successful current-account state |

## Фактические проверки и квитанции

Backend receipts: plan.md, backend.md, backend-fix.md в
`/var/lib/tarelka/four-features-20261209/email-verification/receipts/`; авторские counts/команды/hashes
и независимые backend reports сохраняют собственный scope. FRONTEND receipt содержит точный seal,
source/log hashes, итоговые tests/lint/typecheck/web build и browser artifacts. Не подменять эти
прогоны результатами другого worktree/версии или рассказом без regular terminal receipt.

Frontend browser script выполняется на собственных loopback HTTPS Next + Fastify + localhost32773
n4_test, synthetic capture в NODE_ENV=test. Есть настоящий settings register202→account count0→
explicit confirm→account count1→me verified; другой cookie требует пароль, исходная PWA затем
входит обычно. Legacy/expiry/invitation используют ту же настоящую API границу; UI-only
unavailable/unknown/privacy cases явно перехватываются и не вызывают production DELETE/почту.

## Выпуск и незакрытые внешние проверки

- Финальное независимое whole-feature review и интегрированные проверки/root release ещё впереди.
- Sending domain не настроен: production только explicit N4_MAIL_MODE=disabled; новых account до
  проверки почты нет. Live activation требует owner domain/DNS/From/new key/independent HMAC key.
- Не отправлены реальные письма, не менялись DNS, реальные auth/delete/payment и production.
- Физический iPhone отсутствует: Mail/Safari/installedPWA/logout/expiry handoff не проверен живьём.
- Password reset/email-change API, новые payment gates, SMTP/webhooks/queue не входят в выпуск.
- Rollback сохраняет mandatory registration boundary и additive schema; запрещён возврат к старому
  register201 с созданием account без proof. Disabled не выдаётся за доставку или completed registration.

Feature status: implementation ready for independent review; не final done.

## Final-review correction EV-FR-1

Independent real-browser review reproduced a reload-specific recovery gap after accepted erasure.
The correction exposes only an optional inactive-binding recovery flag from `me` and retains explicit
checked logout in Settings and invitation after reload. A successful response still marked for reset
cannot be announced as anonymous recovery. Original account erasure and lifetime usage continue.
`tests/integration/email-verification.test.ts` names the real-API regression
“exposes inactive binding recovery after reload and checked logout preserves erasure and lifetime usage”.
`tests/unit/settings-compact.test.ts` distinguishes flagged anonymous responses and rejects forged flag
types. Root focused results and the independent original red/repaired browser replay are recorded in
the final review/release evidence; this paragraph alone is not a passing-test claim.
