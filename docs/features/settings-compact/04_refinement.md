# Компактные настройки — Refinement

## Edge Cases Matrix

| Scenario | Input | Expected | Handling |
|---|---|---|---|
| Empty input | Пустые email/password | Native required; POST не уходит | Controlled validation, существующий helper/API |
| Max size | Длинный email, 200/201 знаков password | Нет overflow; backend ограничивает password до 200, rejection виден | Wrapping, existing validation; не хранить пароль |
| Concurrent access | Двойной submit/confirm; поздний me | Один pending POST/DELETE; актуальная identity | Pending guard + generation/abort |
| Network failure | Me/credentials/logout/DELETE/SDK outage | Чёткая ошибка; нет ложного guest/success | Раздельные error states, только явный retry |
| Auth success + me error | POST 200/201, GET 503 | Успех входа известен, роли ещё неизвестны | Notice + read-only retry; не replay credentials |
| Expired session | DELETE 401, logout 401 | Login/session recovery; не удалено | Visible outcome, no automated mutation |
| Already erasing | DELETE 409 | Уже запущено, без новой очереди | Match existing erasure_already_running |
| Modal close pending | Escape после отправки credentials | POST может завершиться; второй pending не стартует | Mutation owner выше modal; clear secret |
| Disclosure collapsed | Details закрыли пока pending или после error | Pending/result видны | Outcome sibling вне details |
| Mixed role | owner+partner / owner-only | Один cabinet, owner precedence | Server flags, no locally granted role |
| Guest erase | authenticated:false | Требуется вход, нет anonymous erase promise | Honest explanation, auth trigger |
| Legal in new tab | Register draft | Draft/mode/modal сохранены | Native newTab links, same component instance |
| Small/short viewport | 320px, мягкая клавиатура/scroll | Все controls достижимы | Max-block-size/overflow modal, no horizontal overflow |
| Injection | HTML-like email/error | Только text, никакого execute | Escaped React rendering |
| Unknown fields/shape | malformed me; missing optional roles | Error for invalid known fields; no rights escalation | Strict settings-only parser |

## Testing Strategy

- Unit/component: строгий settings reader (HTTP/shape/network), роли, pending guards и явные outcomes. Проверять пользовательское поведение, не зеркалировать JSX/classnames. Фокус/нативный modal проверяется настоящим browser, а не только jsdom.
- Integration: сохраняющиеся auth/delete ownership/session/429 contracts; использовать существующие PostgreSQL suites для проверки trust boundary при затронутом общем helper/API. Новых транзакций нет, новые конкурентные DB tests не нужны. Нельзя объявить integration зелёным по одному mocked browser run.
- E2E/browser: семь базовых примеров × Chromium 320/375/1280 и WebKit 375 = 28 profiles на локальном реальном Next runtime с synthetic intercepted API. Дополнительно account errors/races, pending mutations, Telegram close/error, legal new tab и keyboard. Запросы auth/delete перехватываются до backend; реальные destructive операции в QA браузере не выполняются.
- Performance: нагрузочный тест и новая p99 цель не требуются, т.к. backend/модель не меняются. Browser проверяет один initial me, отсутствие duplicate refresh loops и POST replay. Compact height не равна ускорению task completion.

## Test Cases

Основные Given/When/Then —20 named SC в `01_specification.md`; AC mapping и слой — `coverage.md`. Happy path: SC-01/05/12. Error cases: SC-03/06/07/09/13/19. Security: SC-17/18/19. Не выдавать запланированные SC за исполненные tests.

## Performance Optimizations

Один account controller убирает дублирующее чтение состояния; dialog contents/Telegram SDK flow монтируются по необходимости гостя. Не вводить cache authoritative me между аккаунтами. Не делать prefetch mutations. API, DB indexes и bundle dependencies не меняются; speculative micro-optimization не входит в scope.

## Security Hardening

Новых серверных security механизмов нет. Сохранить session credentials/CSP nonce/config bot link, существующие server-role/DELETE validations и rate limits. Проверить negative auth bypass, foreign account, injection текст и 429. Любой новый source guard, если понадобится, должен показать failure на внедрённом дефекте согласно проектному правилу; предпочтительнее behavioral tests без нового guard. Ни пароли, ни cookie/token/initData не попадают в артефакты. Синтетические reserved `.test` inputs. Живой провайдер и реальные письма не проверяются этой фичей.

## Accessibility

Тестировать single main, native link/button/summary, heading/dialog labelling, initial focus, focus containment и return, Space/Enter mode toggle, Escape safety, announcements, minimum 44 targets и modal vertical scroll. Existing global maximumScale restriction остаётся documented limitation. Проверки этой фичи не называются полным WCAG audit или физическим iPhone test.

## Technical Debt

Общие fetchMe/logout wrappers используются за пределами settings; локальные строгие функции уменьшают blast radius. Общую унификацию отложить до отдельного изменения с invite regression coverage. Временная разница mock guest delete и реального API решена честным explanation, не добавлением backend операции. Существующая Telegram-only подсказка кабинета остаётся в отдельном partner-fixes контуре.
