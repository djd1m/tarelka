# Design: Компактные настройки

## Context

Source `8080cd3`. Mock/review: `docs/mockups/settings-2026-12-09/`; actual settings/auth/delete/support прочитаны. Семь base states — guest, login, register, Telegram, email, owner, partner. Это 7 примеров одной структуры; additional loading/error/pending состояния обязательны. Sources/limits перечислены в feature brief.

## Goals / Non-Goals

Goals: короткий landing с 7 visible actions после ready/privacy closed; одна authoritative me state, email-first modal, accessible safe confirmations, scoped styling. Non-goals: новые backend endpoints, anonymous erase, email delivery/verified state, partner cabinet fixes, calendar, PWA/push.

## Decisions

1. Settings-only strict me/logout helpers/controller проверяют HTTP и shape; shared fetchMe используется invite и не требует изменения. Loading/error не равно guest. Последний request generation побеждает, pending mutations не replay-ятся.
2. Server page сохраняет config botDeepLink и nonce. Client shell владеет account state, notices и issued credential operation; форма получает state/actions и не заводит второй me fetch. Native dialog/showModal и details предпочтительны; реальное keyboard/browser поведение проверяется.
3. Authenticated account имеет небольшой device logout; rows `/pro`, `/support`, `/cabinet` появляются один раз. Owner precedence; ordinary/guest label programme. Backend решает права.
4. Account DELETE требует linked account, в отличие от simulated guest mock. Гость видит login explanation, не enabled DELETE. Withdrawal и irreversible 72h erasure показывают последствия до confirm, initial focus Cancel; pending/outcome вне details.
5. Reuse LegalLinks newTab + root SiteFooter; не копировать static legal-preview URLs, demo UI или global CSS selectors. Settings CSS module/root classes сохраняют palette/fonts и не меняют diary/pro/cabinet.
6. Future verification panel вставляется после account summary и получает общие me/refresh. До email-фичи текущая регистрация сохраняется; handler допускает future verification_required/pending/check-mail, не предполагая authenticated success. Email task владеет обязательной проверкой для новой регистрации и расширением API/types/UI, без второй формы.

## Risks / Trade-offs

Dialog требует дополнительного действия для входа; details раскрывается перед data action. Компактная геометрия не доказывает конверсию или скорость. Native modal требует real browser test (jsdom недостаточно). Close pending credential request не отменяет backend login; parent controller завершает результат и исключает duplicate submit. Stale Telegram callbacks cleanup сохраняется. Общий viewport maximumScale остаётся известной accessibility limitation, full WCAG/physical device PASS не заявляется.

## Validation / Rollback

AC/SC 20 mappings и exact FR claims: feature docs. До runtime — independent requirements-validator с spec SHA. До merge — meaningful units, browser 28 base profiles + focus/legal/error/race checks, npm test/lint/build, independent review. API/DB migrations отсутствуют; rollback — revert implementation revision и проверенный web image согласно существующему release runbook. PLAN unit не push/deploy и не меняет root docs/roadmap.
