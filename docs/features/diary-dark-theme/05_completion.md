# Дневник: план завершения и выпуска

Статус: PLAN. Ничего в этом документе не подтверждает завершение реализации или публикации.
Координатор заполнит фактические ревизии, команды, коды и ссылки на receipts после выполнения.

## Pipeline и документальные ворота

1. PLAN: пять документов в текущем каталоге + OpenSpec proposal/design/specs/tasks.
2. Пакетный checker: bidirectional specification↔pseudocode traceability, код0 требуется
   до перехода к VALIDATE. Версия и точный путь фиксируются в receipt; несовместимость
   старых контуров не объявляется успешным gate новой версии.
3. VALIDATE: независимый `requirements-validator`, INVEST/SMART/BDD, digest текущей
   спецификации и Criterion scenarios; READY>=70 без blockers (либо допустимый CAVEATS
   по правилам установленной версии). Блокирующее отсутствие AC/traceability не усредняется.
4. IMPLEMENT: отдельные непересекающиеся API/frontend units, RUN_ID/WORK_UNIT_ID/TRACE_PATH,
   проверенные файловые terminal receipts перед интеграцией.
5. REVIEW: независимый `brutal-honesty-review` с source revision/AC evidence; blockers/high
   устранены до выпуска. Проверки на существование документа не доказывают работу приложения.
6. OpenSpec CLI validates change; dz CLI используется в поддерживаемом установленной версией
   режиме проверки/состояния. Команды/коды запишет tooling receipt, выдуманного `dz go` нет.

## Criterion coverage

Пока план, не completion evidence. Координатор заменит ссылки ниже на реальные test files/titles
после реализации; несуществующие тесты не считаются покрытием.

| Criterion | Planned evidence | Status |
|---|---|---|
| AC-diary-dark-theme-1 | реальныйPG GET day + present/null metadata + no storage | pending |
| AC-diary-dark-theme-2 | реальныйPG account/anonymous/foreign/inactive/deleted + photo authorization | pending |
| AC-diary-dark-theme-3 | date/load-day unit regression и browser delayed A/B | pending |
| AC-diary-dark-theme-4 | UI fixture real values/unknown mass + screenshot/contrast/overflow320/375/1280 | pending |
| AC-diary-dark-theme-5 | browser protected photo success | pending |
| AC-diary-dark-theme-6 | nullable/missing URL и failed image fallback | pending |
| AC-diary-dark-theme-7 | SSR single-anchor semantics + keyboard/44px browser assertions | pending |
| AC-diary-dark-theme-8 | browser loading/error/invalid/empty/consent states | pending |

## Pre-Deployment

- [ ] PLAN/VALIDATE/document gates/CLI проверки завершены; source revision не устарел.
- [ ] Unit, targeted integration, typecheck, lint и сборка проходят.
- [ ] Браузерные артефакты сопоставлены с утверждёнными макетами; оба движка и ширины проверены.
- [ ] Отрицательный owner тест показал красное на локальной мутации и зелёное после восстановления.
- [ ] Независимое ревью завершено, blockers/high закрыты; неподтверждённое явно названо.
- [ ] Backup текущих production image tags/override и rollback command сохранены приватно.
- [ ] Другие незавершённые изменения main не попадут в выпуск случайно; совместимость
  соседнего quota rollout проверена координатором отдельно.
- [ ] Нет секретов, пользовательских снимков/идентификаторов, тестовых значений в runtime.

## Deployment Sequence

1. Построить versioned web/api images из проверенной согласованной ревизии; сохранить build logs.
   Эта фича не требует миграции. Если объединяется с другой фичей, её миграции проходят свои ворота.
2. Обновить только необходимые сервисы через действующий private compose override; не выводить
   runtime.env/docker Env в журналы. Проверить readiness и `/health`.
3. Публичный smoke /diary, ресурсы/CSP, меню, дата/пустое состояние; проверить фактическую версию
   контейнеров. Авторизованные фото проверяются в допустимом контексте без публикации данных.

## Rollback Procedure

Сохранить прежние теги api/web и private override перед обновлением. При неуспехе health или
блокирующем UI/API дефекте восстановить прежние теги и выполнить тот же compose up --wait
для затронутых сервисов; подтвердить health/страницу. Схема БД неизменна, поэтому откат этой
фичи не требует удаления колонок/данных. Проверка отката и реальные теги ещё pending.
Клиент допускает отсутствующий photo_url, старые клиенты игнорируют добавленное поле.

## Monitoring и Handoff

Используются имеющиеся health и журналы API/web; новых PagerDuty/Slack/почтовых интеграций нет.
После выпуска проверить 4xx/5xx photo/day и client errors в пределах доступных журналов;
содержимое питания/ключи S3 не записывать. Численные SLO без замеров не объявляются.
Dev получает commits/контракт/локальные команды, QA — сценарии и синтетические fixtures,
operations — теги/health/rollback. Полные приватные browser/test receipts находятся под
`/var/lib/tarelka/diary-pipeline-20261209/`; публичные отчёты не содержат пользовательские данные.
