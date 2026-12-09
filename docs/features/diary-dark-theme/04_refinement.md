# Дневник: риски и план проверок

Все проверки ниже запланированы. Их наличие в документе не означает успешного запуска.

## Edge Cases Matrix

| Scenario | Input | Expected | Handling |
|---|---|---|---|
| Empty input | пустая/неверная/будущая дата | прежний422, без подстановки сегодня | серверная календарная валидация |
| Max size | длинное название, много позиций/крупные числа | перенос, нет горизонтального скролла320px | scoped CSS и browser fixture |
| Concurrent access | B отвечает перед A; удаление параллельно чтению | UI остаётся B; entries/totals в одном snapshot | existing generation/abort + read transaction |
| Network failure | ошибкаday или img | ошибка дня либо photo fallback; числа не выдуманы | отдельные состояния loader/img |
| Photo absent | null/нет поля/нет строкиphoto/нет normalized key | запись сохранена, нейтральная заглушка | LEFT JOIN + defensive UI |
| Photo purged | purged при оставшемся ключе | photo_url null, числа остаются | metadata predicate |
| Revocation after list | day выдал путь, затем фото закрыто | GET не отдаёт байты; UI fallback | повторная авторизация маршрута |
| Foreign ownership | другая DS/account, подмена пути | нет чужих данных/байтов,404 доstorage | реальныйPG + storage spy |
| Inactive stored owner | recognition.account_id указывает неактивный account | нет пригодного preview/байтов | metadata predicate + существующий photo route |
| Unknown mass | отсутствующая/непригодная масса одной позиции | нет фиктивного0г/общей массы | UI fixture |
| Consent declined | локальныйdeclined | подсказка/переход, нет автоматическойзаписи | существующий consent flow |
| Today midnight | UTC день отличается отMSK | дата сегодня поEurope/Moscow | существующие date helper tests |

## Testing Strategy

- Unit/component: сохранение date/load-day regression; optional/null photo DTO; SSR семантика
  одной ссылки, реальные значения и unknown mass. Не дублировать реализацию тестом на классы.
- Integration: новый GET day/photo contract на изолированном PostgreSQL. Свои account/anonymous,
  чужой owner, inactive stored owner, soft deleted entry, present/purged/missing metadata;
  прежние totals/by_meal/streak неизменны. Spy подтверждает отсутствие storage вызовов при
  построении списка и при отказанной авторизации фото.
- Browser: Chromium и WebKit, ширины320/375/1280; approved day+photo/no-photo/error/empty states,
  длинный текст, date race, клавиатура, single link, image404 fallback. Это fixture smoke на
  реальном web, а не платное распознавание пользовательских фото.
- E2E deployed smoke: после публикации открыть /diary, проверить загрузку ресурсов, health и
  выбранную сборку; приватные записи проверять только авторизованным допустимым контекстом.
  Не объявлять весь пользовательский путь пройденным по одному200 HTML.
- Performance: отдельный load benchmark не требуется этой UI фичей; проверить отсутствие N+1
  storage/SQL и переполнения. Новая гарантия latency не заявляется.

## Test Cases

```gherkin
Scenario: Own saved meal retains numbers with a photo preview
  Given isolated PostgreSQL has an owned saved meal and present normalized photo metadata
  When GET diary is issued with the owning session
  Then existing numbers are unchanged and photo_url is the protected relative scan photo path
  And the day query does not invoke object storage

Scenario: Purged or inaccessible image does not break the diary
  Given saved meal numbers exist and photo metadata is purged or the image GET fails
  When the browser renders the day
  Then it shows a neutral placeholder and keeps the meal result link and saved numbers

Scenario: Late response cannot overwrite selected day
  Given request A is pending and request B is selected
  When B completes and A subsequently completes
  Then the page still shows date B and B data
```

## Security Hardening

Параметризованные owner/date запросы; никакого owner из клиента; active-owner проверка
до storage; нормализация пути на frontend; React escaping подписей без HTML-инъекции.
Негативные проверки auth bypass/cross-owner и непригодной даты обязательны для новой границы.
Существующее edge rate limit не ослабляется; новая auth ручка или платный вызов не вводится.
Не создавать артефакты с пользовательскими снимками или данными питания в Git.

## Accessibility

44px сенсорные цели, focus-visible, labels у date/навигации, читабельные disabled состояния;
заголовки и подписи данных; неинтерактивные метрики без button role/tabindex.
Проверить computed contrast 4.5:1 для обычного текста и3:1 для крупного текста,
keyboard Tab/Enter, длинные русские подписи и overflow в обоих движках.
Автоматический browser smoke не равен полной сертификации WCAG/assistive technology.

## Mutation/negative verification

Блокирующую проверку владения испытать локальным временным дефектом в изолированном worktree:
снятие соответствующего owner/active predicate должно провалить целевой негативный тест.
После восстановления тот же тест должен позеленеть; receipt содержит обе команды/коды.
Не вносить мутацию в production и не коммитить дефект.
Для generation guard достаточно существующего теста с намеренно поздним ответом, если он
уже доказывает регресс; не плодить зеркальные проверки.

## Technical Debt и границы

Нативный календарь сохраняется; маркеры дней с фото остаются отдельным backlog.
Cross-device ограничения других действий result, тарифы, платежи и поддержка не меняются.
В старом дневнике неизвестная масса показывалась как0; новая UI не должна сохранять это
представление, но не обязана переписывать исторические БД данные.
