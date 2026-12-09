# Компактные настройки — coverage plan

Состояние всех product checks: **planned, not run**. Детерминированные docs checks фиксируются только в PLAN receipt вне репозитория. Все критерии объявлены в `01_specification.md`, разделы Functional Requirements и Criterion scenarios; полный BDD там же.

| FR | AC | Named SC-settings-compact-* | Слой / требуемое доказательство |
|---|---|---|---|
|1|1|01,02|Browser geometry/visible semantics 375; all 7 examples|
|2|2|03,04|Strict reader unit + browser delayed/error/stale me|
|3|3|05,06,07|Component/request cases + browser actual modal; network request counts|
|4|4|08|Browser mocked SDK/network errors, nonce/config source review, cleanup regression|
|5|5|09|Checked logout unit/request + browser confirmed guest/error/focus|
|6|6|01,02|Role table cases and single-route browser count; existing support unit|
|7|7|10,11|Browser details/keyboard/cancel; zero DELETE assertion; guest auth explanation|
|8|8|12,13|Request body/outcome component cases + browser pending/collapse/failure|
|9|9|14|Browser new legal tab, persisted synthetic draft, one shared footer|
|10|10|15,16|Browser 28 base profiles + focused keyboard and unaffected page screenshots|
|11|11|17,18,19|Existing API auth/delete integration contracts + focused injection/429 UI cases|
|12|12|20|Component/source review + browser network absence for verification endpoints|

Все FR/AC в строках имеют полный префикс `FR-settings-compact-`/`AC-settings-compact-`. Это сокращение таблицы, не альтернативные machine keys.

## Existing regression surfaces

- `tests/integration/auth-email.test.ts`, `tests/integration/account-delete.test.ts`: authoritative API contracts; real PostgreSQL, separate test compose project. If runtime API/shared auth wrappers change, affected integration suites mandatory before merge; otherwise keep source authority review and existing regression tests, no invented rerun result.
- `tests/unit/telegram-support-entry.test.tsx`: settings support route presence; изменение DOM не повод удалить functional assertion.
- `apps/web/app/invite/[token]/page.tsx`: calls shared fetchMe. Prefer settings-local strict reader; if shared helper semantics change, explicitly test invite loading/error/enroll path.
- `tests/concurrency/account-delete-race.test.ts`, `tests/concurrency/share-card-consent-race.test.ts`: backend invariant suites already exist. UI-only change does not add DB races; if implementation touches delete transaction then scope/plan requires review before proceeding.

## Independent validation input

Validator computes SHA256 of `01_specification.md`, quotes each AC text or links its exact heading, scores the four user stories with INVEST/SMART/quality rubric and cites Criterion scenarios. No AC/SC may be silently dropped. BLOCK if Testable, Completeness or Traceability is zero for any story irrespective of average. Growth seed applicability is no: this is scoped settings reorganization, no acquisition/adoption experiment or new growth obligation; programme route is preserved.
