# Подтверждение почты — Completion plan

Стадия: PLAN/VALIDATE, 2026-12-09. Runtime код/DB не изменены этой единицей.
Наличие этого файла не означает done; runtime/physical/mail proofs ниже пока не получены.

## Порядок реализации

1. Integration owner использует зарезервированную migration018, account/pending/token/admission schema и
   privileges; API type/config seam, N4_MAIL_MODE=disabled в deployment config без mail keys.
2. Backend: mandatory register pending202 + complete201 atomic; legacy authenticated send/confirm;
   revocation shared link/logout/erase; capped DB admission/cleanup; fixed Resend adapter8s.
3. Frontend поверх компактных settings координатора: отдельный202 outcome, checkmail/resend,
   fixed pending/existing confirm pages, in-memoryfragment, inline login/originalpassword proof,
   honest disabled/retry, me refresh наreturn; no stale success fromfailedme.
4. Tests наизолированном PostgreSQL и synthetic capture; все adversarial/race сценарии Refinement;
   npmtest/lint/build и env-wiring checks на финальном integration commit.
5. Независимое ревью получает01_specification+validation-report, actualdiff и evidence. Закрытьblocker/high
   или явно задокументировать ограничение; модель автора не выдаёт своё review за независимое.
6. Координатор решает выпуск disabled; live activation отдельно после ownerdomain/DNS/key/From,
   без обещания отправок/физического iPhone до их фактической проверки.

## Разделение единиц для координатора

PLAN владеет только docs/features/email-verification и openspec/changes/email-verification.
Исполнитель API владеет migration/API/shared contract/adapter, Исполнитель интерфейса — только согласованными web-файлами
после интеграции компактных настроек. Общие manifests, compose, lockfile, номер миграции — один integration owner.
Тестовая и review единицы читают согласованную спецификацию; у каждой именованная положительная receipt с абсолютным путём.
Нельзя объединять частичные, устаревшие, symlink или failed traces. Эта единица не создаёт дочерних агентов.

## Критерии выпуска

- Валидированы все10AC,11FR+3NFR,16SC; requirement↔algorithm declarations и scenario claimsбез пробелов трассировки.
- OpenSpec `validate email-verification --strict --no-interactive` проходит.
- Runtime gate: tests/lint/build на точномcommit; no live mail/network DNS.
- New register disabled: no account/pending/binding/sessionmutation; enabled202 never authenticated;
  finalcomplete atomic uniqueness+ownership+Free sum; legacyemail/TG/anonymousregression зелёные.
- Key толькоapi, headers/log/cache checks и concurrency/guard mutation receipts фактические.
- Review на финальнойревизии, нет незакрытых blocker; выводы автора не выдаются заcrossmodelreview.

## Criterion coverage

Runtime-тесты ещё не написаны/не выполнены PLAN единицей. Таблица implementation coverage должна
быть заполнена исполнителем реальными реальными путями и дословными названиями тестов после прогонов для каждогоAC;
несуществующие пути тестов здесь намеренно не записаны как доказательство. До этого completion gate НЕ пройден.

| Criterion | Planned proof (not executed) |
|---|---|
| AC-email-verification-1 | disabledregister no writes; pending202 noaccount; same/foreignproof completion |
| AC-email-verification-2 | existing sameaccount consume; pending atomic consume+INSERT+link |
| AC-email-verification-3 | replay/expiry/resend/race20, realPG |
| AC-email-verification-4 | adapter failed/unknown/timeout/outsideTX, truthfulUI |
| AC-email-verification-5 | realhooks Origin/JSON/rate;2poolconcurrency5/30/5,caps |
| AC-email-verification-6 | fragmentbeforeasync/fixedreturn/noTGredirect |
| AC-email-verification-7 | legacynull/unverifiedlogin; no inferredverified/merge/quota |
| AC-email-verification-8 | two browsercontexts+PWA refresh; separate physicaliPhone pending |
| AC-email-verification-9 | logout/rebind/emailchangeinvariant/erase/relogin invalidation |
| AC-email-verification-10 | API-onlyconfig, no tokenslogs/persistentcache/bundle |

## Rollout, rollback и наблюдаемость

Первый выпуск использует explicit disabled: прежний login работает, новая регистрация честно отказывает.
Перед включением resend проверить owner handoff Architecture; unknown/failed counters и числа 429/503
допустимы без recipient/token. Если адаптер не работает, явно отключить sending; verified данные сохраняются.
Не откатывать runtime на старый register, который создаёт active account без обязательной проверки:
rollback сохраняет новую disabled registration boundary. Аддитивную схему не удалять при обычном rollback.
Не печатать runtime env/ключи; test mode в production запрещён.

## Остаточные ограничения и статус

- Sending domain владельца не настроен: live activation/mail delivery не выполнены, disabled/test код можно проверять.
- Реальный iPhone отсутствует: отдельная приёмка pending, не подменяется WebKit.
- Password reset/email change, новые payment gates, SMTP/webhooks/queue не входят в этот выпуск.
- Contention существующего global budget lock — названная цена атомарного auth/lifecycle порядка;
  network/KDF остаются снаружи, прежняя квота неизменна.

Feature status: planned; не done. PLAN receipt и docs-only commit не означают готовность runtime.
