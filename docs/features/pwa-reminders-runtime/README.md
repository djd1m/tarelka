# PWA runtime — PLAN, 2026-12-09

Авторизован отдельный план оставшейся PWA-функции. **PLAN revision после независимого
NEEDS WORK; новая независимая ревалидация pending, IMPLEMENT и REVIEW не начаты.**
Первый PLAN `bdce3be` исследовал `312544a`; будущая база R0 после финального email frontend
зафиксирована как `ede56e05eddf29b82c282a421b91cd9b8caf6054` (frontend author `dbda23f`).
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
при желании выбирает вопросы про обед/ужин и местное время. Остаток бесплатных фото виден
в приложении из актуального бюджета; экран блокировки содержит только нейтральное приглашение.
Вход по почте с паролем и доказательство почты при новой регистрации — отдельная функция;
домен отправителя отсутствует, реальная почта остаётся отключённой. Установка не требует почты.

SCQA: manifest существует, но рабочего контура SW/push нет; безопасный возврат зависит от
меняющейся личности и бюджета; как закончить PWA без раскрытия дневника? Добавить малые
проверяемые контуры установки, подписки, расписания и настоящего sender CODE с отключённой
доставкой до конфигурации и выбора пользователя. Причина риска — общая cookie-сессия меняет
account_id; новый frontend-флаг не заменяет серверную границу. Первые принципы: permission не
равно подписка; focus не равно личность; принятие push сервисом не равно показ пользователю.
TRIZ: удобный возврат и приватность совмещаются нейтральным push и свежим запросом после открытия;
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

R0 сверяет именно final email-integrated `ede56e05…` и более поздние изменения перед dispatch;
миграция021 зарезервирована PWA,022 payments. Если индекс изменится, остановить R0 на
coordinator reconciliation; не занимать022 и не менять исторические миграции.
