# Компактные настройки — Completion / будущая приёмка

Текущий статус: PLAN подготовлен; продукт НЕ реализован, не выпущен. Здесь перечислены обязательные будущие gates, а не выдуманные PASS. Независимый VALIDATE должен прочитать точные specification bytes, записать sha256 и AC/scenario scoring по requirements-validator до IMPLEMENT.

## Pre-Deployment checklist

- [ ] VALIDATE: average≥70 и нет blocking-floor нарушений; каждый AC с named SC. При 50–69 исправить и повторить AUTO-validation; <50/любой blocker возвращает PLAN.
- [ ] IMPLEMENT: все 12 FR/20 SC закрыты реальными evidence на точном commit; сохранены семь base states и error/pending cases.
- [ ] `npm test`, `npm run lint`, `npm run build` проходят либо явный blocker остановил merge; реальные stdout/exit codes записаны.
- [ ] Browser 28 profiles + focused keyboard/legal/error/race checks и scoped visual regressions сохранены.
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
