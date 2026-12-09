# Компактные настройки — Architecture

## Границы

Это client-presentation refactor внутри существующего Next.js web. Шесть сервисов, API/routes, схема БД, cookie, провайдеры, consent и денежные контуры не меняются. Новый ADR уровня проекта не нужен: локальное решение — один authoritative settings controller и native modal/details. Рабочая ветка `feat/settings-compact-20261209`, source `8080cd3`.

```mermaid
flowchart TD
  Page[Server settings page: config + nonce] --> Screen[Settings controller / scoped shell]
  Screen --> Account[Account row + future verification seam]
  Screen --> Links[Single pro / support / cabinet rows]
  Screen --> Privacy[Details + confirmation dialog]
  Screen --> Auth[Email dialog + secondary Telegram]
  Auth --> Reader[Strict settings account reader]
  Account --> Reader
  Reader --> API[Existing same-origin auth API]
  Privacy --> Delete[Existing DELETE account API]
  Page --> Footer[Existing root SiteFooter]
```

Footer находится в root layout, а не физически рендерится SettingsPage; стрелка показывает общую поверхность страницы. Никакого второго footer.

## Компоненты и владение

| Узел / предполагаемые пути | Ответственность | Не владеет |
|---|---|---|
| `apps/web/app/settings/page.tsx` | Server config, botDeepLink, nonce, shell | Клиентская сессия, секреты провайдеров |
| `settings-auth.tsx` / новый settings screen controller | Единственное me state, generation/abort, pending credential/logout, notices, modal state | Авторизация ролей на сервере |
| `email-auth.tsx` | Controlled форма и режим; submit delegation; legal drafts | Второй независимый fetchMe/duplicate account row |
| Новый settings-local request/controller module | Строгий me parser, checked logout; повтор использует read | Изменение общего fetchMe контракта invite |
| `telegram-login-button.tsx` | Existing challenge/callback/timeout flow, nonce | Подстановка mock identity, самодельный Telegram auth |
| `delete-data.tsx` | Details, shared accessible confirmation, pending/result; scopes | Backend erase worker, anonymous delete API |
| Новый `settings.module.css` и при необходимости modal helper | Scoped layout/focus/target sizes | Global `.btn`, `a`, `button`, palette `:root` |
| `LegalLinks`, root `SiteFooter`, `/support` | Переиспользование существующих путей | Копирование legal preview или поддержки из макета |

Имена новых файлов уточняет IMPLEMENT; эти границы и требования стабильны. Встроить reusable dialog допустимо только в settings, без навязывания глобальной модальной системы. Pending credential operation живёт выше содержимого диалога, чтобы его закрытие не создавало второй submit; пароль очищается на закрытии/успехе. Email/mode сохраняются в памяти для открытия legal-вкладки. Telegram unmount запускает его существующую cleanup.

## State & concurrency

`AccountState = loading | ready(Me) | error(message,lastKnown?)`. Дополнительно `credential = idle | pending | acceptedAwaitingRefresh`, `logout = idle | pending`, `privacy = idle | confirming(scope) | pending(scope) | outcome`. Generation счетчик покрывает me reads; logout/credential success инвалидируют старое чтение. Abort не считается доказательством отмены mutation. UI mutation не повторяется effect-ом. Реальная сессия остаётся HTTP-only cookie; её содержимое фронт не читает и не записывает.

Ошибка me не равна guest. Опциональные role поля могут отсутствовать; только корректное `true` влияет на подпись, а API авторизует само действие. Authenticated отсутствующий email означает Telegram account label, не выдуманный адрес. Подписка ведёт на `/pro` без копирования тарифных чисел.

## API contracts — сохраняемые

| Запрос | Контракт UI |
|---|---|
| GET `/api/v1/auth/me` | strict status/shape, actual authenticated/email/telegram_linked/owner/partner; ошибка видна |
| POST `/api/v1/auth/login` или `/register` | existing helper/outcomes, migration feedback; один запрос pending |
| POST `/api/v1/auth/logout` | проверить HTTP/network result; refresh before guest |
| Existing Telegram browser endpoints | Existing component и root Mini App login; nonce/config без ослабления CSP |
| DELETE `/api/v1/account` | только linked-account session, confirm+allowed scope; никаких accountId |
| GET `/support` | configured 307 или existing email fallback; settings не знает support bot username |

## External Dependencies

Новых зависимостей/SDK/env/service нет. Сохраняется существующий внешний Telegram SDK, уже описанный в коде; UI должен корректно переживать его недоступность. Resend/email verification, push и payments API не вызываются этим изменением. Тестовые browser routes могут имитировать ответы, но не доказывают живой Telegram login или удаление через 72 ч.

## Security & accessibility tradeoffs

Семь базовых примеров покрывают account/form presentation, но не заменяют loading/error/pending/expired-session checks. Данные свернуты ради короткого landing; последствия не скрываются после раскрытия и повторяются в confirmation, а итог/pending находятся снаружи details. Guest privacy объясняет требование аккаунта: красивый mock не меняет серверную возможность. Native dialog снижает объём самописного focus trap, но browser/keyboard проверка обязательна. Существующее global viewport maximumScale ограничивает zoom и остаётся явным вне-scope риском; полный WCAG PASS не заявляется.

## Future email verification seam

В screen/AccountRow после account summary оставить обычную компонентную точку подключения панели, получающей account state и refresh callback. Текущий `Me` не расширять вымышленными полями; никакого placeholder DOM. Следующий отдельный OpenSpec change определит provider, token lifecycle и реальные verified fields, обязательную проверку сразу для новой email-регистрации по уточнению владельца. Текущий outcome adapter сохраняет нынешний контракт, но должен расширяться веткой `verification_required` / pending / check-mail: это не общий success и не повод показывать «аккаунт создан» либо дублировать форму. Partner cabinet copy/API corrections и photo calendar не являются зависимостями этого релиза.
