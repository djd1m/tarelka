# Diary dark theme — implementation dispatch, 2026-12-09

RUN_ID: diary-dark-20261209. Replaces the completed September bootstrap dispatch; its history remains in Git.

**Пишущий фан-аут:** да
**Координатор пишет:** да
**Разрезы файлов:** да
**Канон:** docs/features/diary-dark-theme/03_architecture.md
**Хеш канона:** 795af825451d58cbb1674dc584605a086c96092d98723b3a1d634d1865ff476f
**Проверка канона:** ВЫПОЛНЕНА
**Проверка владения:** ВЫПОЛНЕНА
**Причина:** —

Frozen acceptance specification: docs/features/diary-dark-theme/01_specification.md,
sha256 a2d4f279312a14896a1b97d6588b536b6437c2769175a3332c8726790d4781a9.
Read-only review and QA follow integration. Each writer uses an isolated worktree and unique
private terminal receipt. Implementers wait for the coordinator's Phase 2 pass.

## Единицы

| Единица | Что пишет |
|---|---|
| frontend | Diary page, view, request DTO, scoped CSS and component tests |
| api | Owned day photo metadata, diary DTO and PostgreSQL contract tests |

## Владение

| Файл | Владелец |
|---|---|
| apps/web/app/diary/page.tsx | координатор |
| apps/web/app/diary/day-view.tsx | frontend |
| apps/web/app/diary/diary-request.ts | frontend |
| apps/web/app/globals.css | frontend |
| tests/unit/diary-day-view.test.tsx | координатор |
| apps/api/src/diary/get-diary-day.ts | api |
| apps/api/src/routes/diary.ts | api |
| tests/integration/diary-photo-metadata.test.ts | api |
| tests/concurrency/get-diary-day-consistency.test.ts | api |
| docs/dispatch-plan.md | координатор |
| docs/source-versions.md | координатор |
| docs/features/diary-dark-theme/validation-report.md | координатор |
| docs/features/diary-dark-theme/05_completion.md | координатор |
| docs/features/diary-dark-theme/review-report.md | координатор |
| openspec/changes/diary-dark-theme/tasks.md | координатор |
| scripts/qa/diary-dark-theme.mjs | координатор |
| scripts/qa/diary-calendar-regression.mjs | координатор |
| docs/operations/diary-dark-theme-release-2026-12-09.md | координатор |
| docs/toolkit-map.md | координатор |
| docs/verification/diary-dark-2026-12-09/mobile-working.png | координатор |
| docs/verification/diary-dark-2026-12-09/README.md | координатор |

## События разреза

| Новый файл | Разрезан из | Владелец |
|---|---|---|
| `apps/web/app/diary/day-view.tsx` | `apps/web/app/diary/page.tsx` | frontend |

Changes to ownership or frozen contracts require a coordinator update before another writer starts.
Calendar photo markers, pricing, payments and partner mechanics are outside this feature.

After frontend delivery, page.tsx and its component test passed to the coordinator for the
independent review's native-calendar and midnight-hydration corrections. No frontend writer
remains active on those paths.
