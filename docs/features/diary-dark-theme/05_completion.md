# Дневник: план завершения и выпуска

Статус: завершено и опубликовано 2026-12-09; production smoke подтверждён в18:35 UTC.
Ниже — фактические проверки и границы доказанного. План выпуска не означает выполненного выпуска.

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

| Criterion | Test file | Test title |
|---|---|---|
| AC-diary-dark-theme-1 | tests/integration/diary-photo-metadata.test.ts | returns protected anonymous photo paths and nullable metadata without storage calls or leaked keys |
| AC-diary-dark-theme-2 | tests/integration/diary-photo-metadata.test.ts | isolates foreign days and rejects guessed photo paths before storage |
| AC-diary-dark-theme-3 | scripts/qa/diary-dark-theme.mjs | SC-DD-3 Latest selected Moscow date wins |
| AC-diary-dark-theme-4 | scripts/qa/diary-dark-theme.mjs | SC-DD-4 Approved visual hierarchy uses real values |
| AC-diary-dark-theme-5 | scripts/qa/diary-dark-theme.mjs | SC-DD-5 Available photo preview |
| AC-diary-dark-theme-6 | scripts/qa/diary-dark-theme.mjs | SC-DD-6 Missing or revoked photo fallback |
| AC-diary-dark-theme-7 | scripts/qa/diary-dark-theme.mjs | SC-DD-7 One keyboard and touch action per meal |
| AC-diary-dark-theme-8 | scripts/qa/diary-dark-theme.mjs | SC-DD-8 Explicit loading error empty and consent states |

## Implementation verification — completed

Application source: 857f770 (later commits before publication add documentation only).

- 851 unit/guard checks passed; two pre-existing skips. TypeScript and full ESLint passed;
  the two added executable browser harnesses also passed explicit ESLint and node --check.
- 82 PostgreSQL checks passed in 11 files on isolated n4_test: ownership/photo metadata,
  day snapshot concurrency, authentication and the separately approved lifetime Free budget.
  The API unit separately ran 20 checks and demonstrated a real red owner-predicate mutation
  followed by a byte-restored green run. One and eight entries each used five actual SQL calls.
- 43 browser scenario groups passed on fixed source across Chromium/WebKit at320/375/1280px,
  with source hashes checked before/after. Includes actual data, URL refusal, photo404 fallback,
  navigation by keyboard/tap/mouse, all diary states and date race/bounds. Computed main-content
  text contrast had no failures; footer and physical iPhone were not certified by this audit.
- Independent review reproduced and then verified fixes for a center-click calendar failure
  and a Moscow-midnight hydration mismatch. The native picker is visibly open in Chromium;
  WebKit trusted invocation/fallback/hydration are checked, not the physical iOS system dialog.
  The midnight SSR unit test was red before the fix and green after it.
- All three versioned Docker images built from the same clean application revision857f770.
  Untracked workspace work/ and local secrets were absent from the release checkout.

The first expanded integration command included the older real-MinIO erasure suite and could
not run that file: its fixture endpoint19999 was absent; historical MinIO image registries
also refused retrieval. The clean82-check run excludes that file. No real-MinIO/Cloud.ru
physical-deletion claim is made by this release; fake-storage ownership/erasure checks remain
part of the passed selected suite. Production S3 configuration is unchanged.

Phase4 review: READY,8/8AC, оба найденных замечания исправлены. Выпуск и production smoke завершены;
фактические теги, ограничения и откат: `docs/operations/diary-dark-theme-release-2026-12-09.md`.
Private evidence: /var/lib/tarelka/diary-pipeline-20261209/. No user photographs or secrets in Git.

## Pre-Deployment

- [x] PLAN/VALIDATE/document gates/CLI проверки завершены; source revision не устарел.
- [x] Unit, targeted integration, typecheck, lint и сборка проходят.
- [x] Браузерные артефакты сопоставлены с утверждёнными макетами; оба движка и ширины проверены.
- [x] Отрицательный owner тест показал красное на локальной мутации и зелёное после восстановления.
- [x] Независимое ревью завершено, blockers/high закрыты; неподтверждённое явно названо.
- [x] Backup текущих production image tags/override и rollback command сохранены приватно.
- [x] Другие незавершённые изменения main не попадут в выпуск случайно; совместимость
  соседнего quota rollout проверена координатором отдельно.
- [x] Нет секретов, пользовательских снимков/идентификаторов, тестовых значений в runtime.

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
фичи не требует удаления колонок/данных. Реальные теги: n4-tarelka-{api,web,recognizer}:diary-trial-20261209.
Команда восстановления и прежние теги сохранены приватно; боевой откат не понадобился и не исполнялся.
Клиент допускает отсутствующий photo_url, старые клиенты игнорируют добавленное поле.

## Monitoring и Handoff

Используются имеющиеся health и журналы API/web; новых PagerDuty/Slack/почтовых интеграций нет.
После выпуска проверить 4xx/5xx photo/day и client errors в пределах доступных журналов;
содержимое питания/ключи S3 не записывать. Численные SLO без замеров не объявляются.
Dev получает commits/контракт/локальные команды, QA — сценарии и синтетические fixtures,
operations — теги/health/rollback. Полные приватные browser/test receipts находятся под
`/var/lib/tarelka/diary-pipeline-20261209/`; публичные отчёты не содержат пользовательские данные.
