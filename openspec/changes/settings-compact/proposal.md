# Change: Компактные настройки

## Why

Текущий `/settings` повторяет camera/diary/cabinet переходы и показывает сопоставимо крупные кнопки для разных задач. Принята одна структура из `docs/mockups/settings-2026-12-09/` с 7 примерами состояния. Реальные auth, consent, delete и support контракты должны пережить перенос в короткий landing и диалоги.

## What Changes

- Компактная строка аккаунта, один список subscription/support/role-aware cabinet, явная camera/diary навигация.
- Email-first login/register в доступном modal, существующий Telegram вторым способом; строгие loading/error/me/logout states без false guest/success.
- Privacy disclosure, разные safe confirmation и реальные mutation outcomes; guest получает честное требование входа вместо simulated deletion.
- Scoped settings CSS,44px основные targets, responsive/keyboard/legal-tab checks; текущие legal documents и общий footer.
- Компонентный seam будущей обязательной проверки почты для новой регистрации. Новый API/письма/verified badge принадлежат отдельной следующей фиче; register outcome adapter расширяем для verification_required/pending/check-mail.

## Impact

- Capability: `settings` (new change-level specification describing existing screen contracts plus compact behavior).
- Runtime candidates: `apps/web/app/settings/` и focused tests; existing shared auth helpers/API/DB semantics сохраняются.
- Полный acceptance source: `docs/features/settings-compact/01_specification.md` (12 FR,20 SC), architecture/algorithms/план проверок рядом.
- Нет API/схемы/env/package/provider changes, anonymous erase API, тарифных или платёжных изменений. Partner cabinet fixes/photo calendar идут отдельно.
- PLAN docs не означают выполненную реализацию или release. Независимые VALIDATE и REVIEW обязательны.
