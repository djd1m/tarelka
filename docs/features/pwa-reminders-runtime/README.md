# PWA runtime — PLAN, 2026-12-09

Авторизован отдельный план оставшейся PWA-функции. **PLAN intent revision: свежая независимая
валидация pending, IMPLEMENT и REVIEW не начаты.** Предыдущий READY7a9b3e8 на a07971bd…
исторический; запрет OS meal/count был авторским сужением, а не инструкцией пользователя.
Первый PLAN `bdce3be` исследовал `312544a`; historical caller audit выполнен на
`ede56e05eddf29b82c282a421b91cd9b8caf6054` (frontend author `dbda23f`); R0 freeze actual final main
выполняется после НОВОГО intent VALIDATE, с учётом dependency checkpoint03a3794.
Это docs-only обновление не переносит исходники в данный worktree и не означает deployment.
Ветка `feat/pwa-runtime-20261209`; production, БД, переменные и секреты не изменены.

Применены прочитанные `sparc-prd-mini`, `feature-navigator`, `security-patterns`,
`goap-research-ed25519` и `problem-solver-enhanced`. Explore пропущен: владелец дал ясный
бриф и ограничения, используются предыдущие CJM/мокапы. Режим AUTO только для PLAN;
он не отменяет отдельный VALIDATE. Контур feature-lifecycle задаёт пять ролей:

```yaml
DOCUMENT_ROLE_MAP:
  specification: 01_specification.md
  pseudocode: 02_pseudocode.md
  architecture: 03_architecture.md
  refinement: 04_refinement.md
  completion: 05_completion.md
```

[Исходное проектирование](../pwa-install-and-reminders/README.md) и его
[design validation](../pwa-install-and-reminders/validation-report.md) сохранены.
Замороженная спецификация имеет SHA-256
`df948cec3993710679fc2050640ab816fed9ef351b549a864605a6838c156e4b`.
Её READY относится только к требованиям/CJM/design-stage, а не к этому runtime-плану.
Новый [OpenSpec change](../../../openspec/changes/pwa-reminders-runtime/proposal.md)
расширяет область отдельно. Новый план уточняет открытые решения, не переписывает старое доказательство.

## Product Brief and Solution Strategy

Посетитель устанавливает приложение с узнаваемой существующей иконкой, продолжает анонимно,
при желании выбирает OS вопросы про обед/ужин и местное время. Отдельный show_remaining
control/defaultfalse разрешает actual Free snapshot в том же push после truthful preview. Обычный
остаток внутри приложения сохраняется. Экран блокировки не получает health/diary/identity данные.
Вход по почте с паролем и доказательство почты при новой регистрации — отдельная функция;
домен отправителя отсутствует, реальная почта остаётся отключённой. Установка не требует почты.

SCQA: manifest существует, но рабочего контура SW/push нет; безопасный возврат зависит от
меняющейся личности и бюджета; как закончить PWA без раскрытия дневника? Добавить малые
проверяемые контуры установки, подписки, расписания и настоящего sender CODE с отключённой
доставкой до конфигурации и выбора пользователя. Причина риска — общая cookie-сессия меняет
account_id; новый frontend-флаг не заменяет серверную границу. Первые принципы: permission не
равно подписка; focus не равно личность; принятие push сервисом не равно показ пользователю.
TRIZ: полезный выбранный meal push/optional service-quota snapshot совмещается с запретом
health/identity и свежим запросом после открытия;
параллелизм и отзыв — короткой транзакцией допуска, без сети под блокировками.

Обычные решения плана: существующая иконка без нового брендинга; quiet 22:00–09:00 как явно
показываемый изменяемый стартовый выбор; варианты времени 12:30/19:00 только подсказки, пока
пользователь не выбрал категории, время и зону. Ни одна категория не включается автоматически.
Один сигнал на категорию/местную дату, не чаще 20 часов на installation+category и максимум
два различных допуска на installation+UTC-day. Retry сохраняет original admitted_at и исходный
UTC admission day: тот же event не считается повторно и не переносится в новый день. Это ограничители шума, а не обещание доставки в минуту. Числа могут
быть пересмотрены в VALIDATE, но исполнитель не должен угадывать их.

Измеримость: число разрешений/отказов — `наш журнал` (только закрытые enum), количество текущих
подписок/accepted/unknown — `наша БД`, иконка/iPhone/доставка — `ручное измерение: устройство,
версия ОС, локальное время, разрешение, фактическое наблюдение`. Цели конверсии не выдуманы.
Ни тарифы, ни lifetime10, ни существующие ограничения модели/платежей/партнёров не меняются.

## Коррекция после независимого VALIDATE

Отчёт commit `b4dcf26078e7f8a330b06606908da346c9ae5d8f` заморожен на спецификации
`146227577bfa66e88fbebda8f0df3feed8bd19de965c24e20b8a9544ebc5a60c`: NEEDS WORK,
RV-PWAR-01 blocker. Автор не изменяет этот отчёт и не объявляет findings независимо закрытыми.
Новая ревизия готовит проверяемые исправления RV-PWAR-01..03 для отдельной ревалидации root.

- RV-PWAR-01: code-owned version `webpush-providers-20261209-v1` определяет только exact
  `web.push.apple.com`, `fcm.googleapis.com`, `updates.push.services.mozilla.com`; primary
  provenance и её пределы в03. Env выбирает непустое подмножество, никогда не расширяет universe.
  Unknown/unmapped/missing/empty→live startup/capability refusal; fixtures только injected
  constructor при NODE_ENV=test, без env/live bypass. AC9 имеет named unrecognized-public-host
  negative даже при env listing и recognized exact-host positive без настоящего provider request.
- RV-PWAR-02:20h строго per installation+category;2 distinct admissions per installation+UTC-day;
  retry использует immutable first admitted_at/исходный день и не прибавляет второй admission.
- RV-PWAR-03: R3 владеет реальными вызывающими email store/email login/двумя Telegram путями
  и refactor caller-held locks перед общей hook. Текущий budget lock сериализует identity paths;
  существующий deadlock не утверждается. Caller audit на финальной базе находится в03.

R0 фиксирует actual latest main после свежей intent-валидации, сверяя historical `ede56e05…`
и более поздние source/dependency/recovery изменения перед dispatch;
миграция021 зарезервирована PWA,022 payments. Если индекс изменится, остановить R0 на
coordinator reconciliation; не занимать022 и не менять исторические миграции.

## Intent revision: исходный запрос полностью в OS push

Оригинальная просьба: «в пуш уведомлениях…информировать…об остатке бесплатных снимков…задавать
вопросы а что у тебя на обед/ужин». Этот план исполняет её напрямую: selected meal вопрос в OS,
service quota только при отдельном visible opt-in с preview. Это не новое требование согласовать
саму функцию; user уже её запросил. Разрешение ОС/выбор пользователя остаются отдельными действиями.
Квота не является данными о питании; нутриенты/дневник/фото/состав/имя/почта запрещены всегда.

[Runtime CJM handoff](cjm-runtime-handoff.md) описывает preview/checkbox/OS/click и заменяет
только generic-OS сужение runtime-плана. Frozen старые макеты/CJM/design reports и независимые
runtime reports b4dcf260/7a9b3e8 не редактируются; прежний READY не распространяется на этот hash.
Root заново валидирует этот intent. R0 затем фиксирует actual latest main (наблюдаемый root
checkpoint03a3794), сохраняет root-owned dependency/audit evidence и21/22 migration reservations.
