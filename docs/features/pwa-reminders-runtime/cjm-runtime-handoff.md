# CJM handoff: выбранные вопросы и остаток в OS push

Intent PLAN revision,2026-12-09; новый runtime VALIDATE pending. Это handoff к первоначальному
запросу «в пуш уведомлениях…об остатке бесплатных снимков…вопросы…на обед/ужин» и к design CJM
PWA-07/PWA-08. Frozen старые макеты, спецификация дизайна и validation reports не переписываются.
Заменяется только прежнее авторское runtime-сужение «generic OS invite, всё полезное внутри».
Исторический READY7a9b3e8 на a07971bd… не разрешает реализацию нового payload/copy.

| Шаг | Что человек выбирает/видит | Нормативная runtime граница |
|---|---|---|
|1. Установить | Share→«На экран Домой», существующая иконка; можно пользоваться анонимно | установка не создаёт аккаунт, не требует email и не включает permission/напоминания |
|2. Выбрать время | lunch/dinner отдельно off; время/видимая IANA-зона/quiet/pause подтверждаются | не угадывать locale/IP/time; примеры12:30/19:00 не становятся согласием |
|3. Выбрать остаток | checkbox «Показывать остаток бесплатных снимков в уведомлении», defaultfalse | выбор относится к OS preview/push; обычный Free индикатор приложения не скрывается |
|4. Preview ДО enable | точный вопрос категории, при checkbox и actual known Free — фактическое число из fresh auth/me | нет непомеченного demo3/10; Pro/null/error/reset-required — без числа; native APIs не вызываются |
|5. Объяснение | «Остаток будет виден в уведомлении, в том числе на экране блокировки. Это число на момент подготовки; после открытия покажем актуальный остаток» | service quota не является дневником/здоровьем; никакого фото/состава/ккал/имени/почты в OS |
|6. Включить | прямое отдельное нажатие «Включить выбранные напоминания»; при поддержке реальный native prompt | native permission + server active current binding обязательны; denied/disabled/failure сохраняют off; без автоматической регистрации |
|7. OS в выбранное время | «А что у тебя на обед?» или «А что у тебя на ужин?»; selected optional actual Free snapshot | fixed15min TTL,20h installation+category,2distinct installation+UTC-day; no catch-up; Pro/unknown без quota upsell |
|8. Открыть/остановить | fixed same-origin entry; свежий auth/me и реальный текущий остаток; изменить checkbox/время/пауза/отключить | payload не авторизация; revoke-first0network. Уже допущенный request может завершить ранее согласованный snapshot, его нельзя обещать отозвать из ОС |

## Copy contract, не демонстрационный текущий остаток

Title всегда «Тарелка». Shared pure formatter в02 задаёт вопрос и формы числа. В этой таблице
условия — тестовые входы, не числа, которые UI имеет право выдавать за текущие.

| Реальный admission/preview вход | Текст после выбранного вопроса |
|---|---|
| show_remaining=false | нет строки квоты и нет free_remaining в payload |
| show_remaining=true, known1 Free | «Остался 1 бесплатный снимок.» |
| show_remaining=true, known2..4 Free | «Осталось N бесплатных снимка.» |
| show_remaining=true, known5..10 Free | «Осталось N бесплатных снимков.» |
| show_remaining=true, known0 Free | «Бесплатные снимки закончились.»; никакого обещания free анализа |
| Pro, nullable/partial-unknown/missing budget ref | только meal вопрос, число опущено; preview объясняет отсутствие точного числа |
| inactive/reset-required binding | enable/send не подтверждается; recovery, без старого числа и личных данных |

Число берётся sender read-only под актуальными admission locks, без ensureTrialBudget/создания/
слияния/дебита. Другой скан/оплата после допуска может изменить его до доставки; snapshot не live
счётчик. На allowed retry актуальные choice/actor/entitlement перечитываются; original admitted_at,
UTC admission day и лимиты не перезаписываются. Никаких extra quota-only push сверх meal slots.

Проверка handoff: built UI на320/375/1280px, preview off/on/known/null/0/Pro и native-counter0до
нажатия; реальный local encrypted payload fixture показывает exact question/count/omission;
DB barriers доказывают readonly canonical budget и обе стороны revoke/charge/payment race.
Реальный permission/push реальному устройству остаётся отдельно разрешённым A1, здесь не выполнен.
