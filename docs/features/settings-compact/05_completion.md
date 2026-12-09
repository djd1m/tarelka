# Компактные настройки — Completion / будущая приёмка

Текущий статус: IMPLEMENT выполнен, готов к независимому REVIEW; не выпущен. Независимый VALIDATE 1412cd8: READY 93.5, frozen spec sha256 `be6f97eba25829f9d967f8c51ebfda96fbbe4de25175b46d83ae90d901892268`. Реальные результаты и границы текущего прогона перечислены ниже; review/release остаются отдельными gates.

## Pre-Deployment checklist

- [x] VALIDATE: average≥70 и нет blocking-floor нарушений; каждый AC с named SC. При 50–69 исправить и повторить AUTO-validation; <50/любой blocker возвращает PLAN.
- [ ] IMPLEMENT: все 12 FR/20 SC закрыты реальными evidence на точном commit; сохранены семь base states и error/pending cases.
- [x] `npm test`, `npm run typecheck`, `npm run lint` и scoped production web build проходят; реальные stdout/exit codes записаны. Полный monorepo build не запускался: API/recognizer не менялись.
- [x] Browser 28 profiles + focused keyboard/legal/error/race checks и scoped visual regressions сохранены.
- [ ] Security review: no credentials in artifacts; API auth/roles/delete scope/CSP не ослаблены; guest-delete не обещается.
- [ ] Independent REVIEW: нет blocker/high без явного решения владельца; известные ограничения записаны.
- [ ] Rollback на точной ревизии составлен и проверен до deployment; docs обновлены по фактической реализации.

## Deployment Plan

1. Integration owner принимает terminal receipts PLAN→VALIDATE→IMPLEMENT→REVIEW, проверяет разрешённые diff paths, hashes и чистое рабочее дерево. Feature worktree не меняет root worktree/index/locks.
2. До выпуска прогнать стандартные checks на integration revision; screenshot/browser only со synthetic data и перехваченными mutations. Production rollout — только в рамках отдельной авторизации координатора; эта PLAN-единица не пушит и не деплоит.
3. После разрешённого rollout выполнить read-only `/settings`, `/pro`, `/support` и navigation smoke. Реальный login через email/Telegram допустим только с явно предоставленным тестовым аккаунтом; реальное удаление не делать в smoke.

## Rollback Procedure

UI/API/schema migrations не требуются. Integration owner выбирает revert implementation commit(ов), сохраняет последующие независимые изменения и запускает build/browser smoke перед redeploy предыдущего web image. Точный image/revision и команды зависят от release runbook и фиксируются release owner; не подставлять выдуманный `deploy.sh`. Нельзя восстановить удалённые данные UI rollback-ом: feature не выполняет данные операции автоматически.

## CI/CD

Существующий pipeline: `npm test` → `npm run lint` → `npm run build`; deployment использует действующий operational runbook, новый pipeline/script не добавляется. В PLAN выполняются только проверки документации: OpenSpec validation, FR↔algorithm/AC↔SC linkage, links, diff/scope/whitespace. Ни один docs check не означает product test pass.

## Monitoring and Logging

| Сигнал | Как проверять | Реакция / граница |
|---|---|---|
| me read errors / guest flash | synthetic browser scenario + existing server logs без PII | Ошибка видна с retry; новых аналитических событий нет |
| login/logout/delete failures | существующие API responses/logging + test scenarios | Нет false success, пользовательский retry по контракту |
| horizontal overflow / broken focus | Browser artifacts 320/375/1280, keyboard recording | Исправить до merge; реальные устройства отдельно |
| Telegram SDK недоступен | browser failure scenario, existing component error | Сохраняется email path; live Telegram отдельно |

Новых PagerDuty/Slack/email alerts, retention pipelines и метрик конверсии здесь нет. Existing logging политики остаются прежними, credentials/session token/initData не логируются. Неизмеренные production p99/CPU/error-rate не выдаются за результат этой UI фичи.

## Handoff

- Development: читать brief/spec/algorithms/architecture, реализовывать в isolated worktree; один писатель на файл; общий config/lockfile не менять без необходимости.
- QA: coverage 20 SC, базовые 28 profiles плюс errors/pending/keyboard; synthetic API fixtures и реальные browser semantics; report includes exact revision, commands and scope.
- Operations: no schema/env/service changes; release owner фиксирует image/revert и smoke, без data mutations.
- Следующий email-verification контур: account-state seam после account row; новые API поля/provider/token flow должны пройти свой VALIDATE. Cabinet/photo-calendar — отдельные фичи.

## Limits of Completion Evidence

Статический макет и документация не доказывают live auth, email delivery, фактическое стирание через 72 часа, физическое устройство или полное WCAG соответствие. Успешный docs validation доказывает проверяемость плана, а не реализацию требований.


## Implementation evidence — 2026-12-09

RUN_ID `settings-compact-20261209`, WORK_UNIT_ID `implement`. Source: dispatch 98d236a и замороженная specification из VALIDATE. Commit/hash и полная квитанция: `/var/lib/tarelka/four-features-20261209/settings-compact/receipts/implement.md` (создаётся после commit). Никакого push/deploy в этой единице.

Внедрены scoped settings shell/CSS, один строгий account reader с latest-result ownership, честный checked logout, controlled email form в native modal, сохранённый secondary Telegram flow, один role-aware cabinet route, privacy details с разными подтверждениями и реальными outcome handling. Legacy `EmailAuth(onChange)` для invite сохранён; form markup переиспользуется. Shared auth-request/API/DB/CSP/root footer/config не менялись (SHA входов сверены). Будущая проверка почты по-прежнему отдельная фича: новый pending/check-mail контракт расширяет outcome adapter и strict reader, не дублирует форму.

Фактически исполнено (Node22 в PATH для вложенных процессов):

| Проверка | Реальный результат | Evidence |
|---|---|---|
| `npm test` | 95 файлов passed; 876 tests passed, 2 skipped (878 total)| external `implement-tests.log` |
| `npm run typecheck` | exit0 | external `implement-typecheck.log` |
| `npm run lint` | exit0 | external `implement-lint.log` |
| Local shared declarations + `next build apps/web` | exit0; production web build | external `implement-web-build.log` |
| `node tests/browser/settings-compact.mjs` с explicit local SETTINGS_BASE | 28 base profiles + 18 focused checks passed; no page errors| external `browser/results.json`, `implement-browser.log`, synthetic screenshots |

Browser использовал настоящий production Next runtime на своём 127.0.0.1 порту и собственный local HTTPS proxy: существующий CSP upgrade-insecure-requests не давал WebKit загрузить HTTP loopback chunks. Throwaway self-signed cert находится вне Git, `ignoreHTTPSErrors` относится только к explicit loopback test context, production CSP не ослаблялся. Все API/Telegram SDK перехвачены synthetic fixtures; реальные auth/delete/provider операции не отправлялись. Оба своих сервера остановлены после проверки по PID/cwd/cmdline.

## Findings repaired before freeze

- Browser: после logout фокус пытался попасть на ещё disabled guest button. Восстановление перенесено после снятия pending/accepted lock; browser проверяет именно активный Sign in.
- Browser: native modal разрешал Tab уйти с последнего control в browser chrome/body. Добавлен settings-only first/last wrap handler; 14 Tab и 14 Shift+Tab проверяют containment и видимый focus в обоих движках.
- Preliminary coordinator source review: pending DELETE мог завершиться после переключения аккаунта. Privacy busy теперь синхронно блокирует logout/credential/open-auth starts, DeleteDataScreen игнорирует post-unmount result/callbacks, parent refresh не стартует после unmount. Held-DELETE browser checks подтверждают disabled logout, отсутствие logout/auth POST и outcome исходной операции.
- Preliminary coordinator source review: POST success + корректный me guest оставлял accepted lock навсегда. Теперь это error/re-login branch с сохранённой почтой и очищенным паролем; отдельный browser test требует ровно второй явный POST пользователя. POST success + failed me сохраняет только read retry, без credential replay.
- Test setup: первый npm ci под system Node18 пропустил sharp native optional binary; повтор pinned ci под Node22 исправил окружение. Вложенный npx font harness также требовал Node22 в PATH. Последний полный прогон зелёный, тесты/пороги не ослаблялись.

Это не независимый REVIEW. Истёкшие сессии, injection-like text,429 иDELETE failures проверены в UI/requests; серверные authority/transaction contracts сохранены без изменения исходников. PostgreSQL integration/concurrency suites отдельно не запускались: нет новой серверной/DB логики. Не проверены live Telegram/provider login, реальные письма, стирание через 72 часа, физический iPhone, screen reader и полный WCAG. Existing global maximumScale limitation не исправлялась. API/recognizer build и release smoke на deployment host не выдаются за результат web unit.

## Criterion coverage

| Criterion | Test file | Test title |
|---|---|---|
| AC-settings-compact-1 | tests/browser/settings-compact.mjs | Compact ready states and responsive targets |
| AC-settings-compact-2 | tests/unit/settings-compact.test.ts | rejects failed HTTP even with a guest-shaped envelope, malformed JSON, and network failure |
| AC-settings-compact-3 | tests/browser/settings-compact.mjs | email success/migration/duplicate submit/logout and credential errors |
| AC-settings-compact-4 | tests/browser/settings-compact.mjs | privacy errors/expired session, Telegram pending-close cleanup/challenge failure |
| AC-settings-compact-5 | tests/browser/settings-compact.mjs | escaped account text, owner-only label, logout refresh recovery and short modal scroll |
| AC-settings-compact-6 | tests/unit/settings-compact.test.ts | uses server flags conservatively for %j |
| AC-settings-compact-7 | tests/browser/settings-compact.mjs | guest, modal keyboard, mode focus, legal draft and safe close |
| AC-settings-compact-8 | tests/browser/settings-compact.mjs | privacy cancellation/scopes/pending/collapse/erasure refresh |
| AC-settings-compact-9 | tests/browser/settings-compact.mjs | guest, modal keyboard, mode focus, legal draft and safe close |
| AC-settings-compact-10 | tests/browser/settings-compact.mjs | Compact ready states and responsive targets |
| AC-settings-compact-11 | tests/unit/settings-compact.test.ts | sends only confirmed scope %s without foreign account identity |
| AC-settings-compact-12 | tests/unit/settings-compact.test.ts | keeps migration and registration success separate from rejection |
