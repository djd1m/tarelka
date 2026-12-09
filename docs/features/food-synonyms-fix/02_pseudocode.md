# Алгоритмы исторической правки food-synonyms-fix

Восстановлено09.12.2026 по исходникам a697827, `01_changes.md` и `05_completion.md`.
Это трассировка существующего поведения, без новых правок seed, запуска БД или повторного заявления
исторических тестовых результатов. Пропущенный дамп не объявляется проверенным.

### Algorithm: VerifySeedSourceCorrespondence
REQUIREMENT: `FR-food-synonyms-fix-1`
REQUIREMENT: `AC-food-synonyms-fix-1`
Источник: `tests/unit/food-synonym-seed.test.ts`, `packages/db/seed/food-synonym.ru.json`,
`tests/fixtures/fdc/food.csv`.
1. Прочитать source_id/name_en fixture; для каждого seed item и recipe part получить expect_en.
2. Отвергнуть пустое ожидание и отсутствующий ID. Первое слово ожидания должно стоять в начале name_en;
   последующие — совпадать целыми словами, не подстроками.
3. Проверить, что ожидание выделяет ровно свой ID среди fixture; не допускать alias-дублей normalized_name.
4. Если FDC_DUMP_DIR не задан, отдельный тест сравнения с дампом skipped. Если задан, прочитать файл
   и сравнить настоящие строки; несуществующий файл даёт отказ, не скрытый skip.
5. Смысл и способ приготовления из исторической таблицы проверяет человек; алгоритм не выводит
   USDA ID из имени произвольно и не доказывает смысл без выбранного ожидания.

### Algorithm: ReplaceOwnedCuratorSeedAtomically
REQUIREMENT: `FR-food-synonyms-fix-2`
REQUIREMENT: `AC-food-synonyms-fix-2`
Источник: `packages/db/src/seed/load-food-synonyms.ts`, `scripts/seed-food-synonyms.ts`.
1. Проверить дубликаты нормализованных русских имён; при наличии вернуть rejected без записи.
2. Открыть транзакцию; LOCK TABLE food_synonym IN SHARE ROW EXCLUSIVE MODE.
3. Выделить curated_by входного файла и удалить прежние строки только этих кураторов.
4. Для каждой строки проверить строго одну форму (прямая/recipe); разрешить все source_id в food_item.id.
   Для частей проверить сумму долей в пределах заданного tolerance, без самостоятельной нормализации.
5. При любом rejected откатить всю транзакцию. Иначе вставить все валидные строки и COMMIT.
6. Повторный запуск заменяет тот же набор; блокировка сериализует параллельные загрузки.
7. Строки, удалённые из входного файла, исчезают только в принадлежащих ему curator-пространствах;
   ручные правки под той же меткой тоже заменяются — ограничение существующего контракта, не баг этого документа.

### Algorithm: PreserveHistoricalFoodSnapshots
REQUIREMENT: `FR-food-synonyms-fix-3`
REQUIREMENT: `AC-food-synonyms-fix-3`
Источник: `scripts/seed-food-synonyms.ts`, `packages/db/src/seed/load-food-synonyms.ts`.
1. CLI создаёт pool для явного DATABASE_URL и вызывает только loadFoodSynonyms.
2. Изменяемая таблица — food_synonym; загрузчик не выполняет UPDATE recognition/diary_entry/source_snapshot.
3. При успехе вывести inserted/replaced, при rejected вернуть ненулевой exit. Закрыть pool.
4. Сохранённые снимки не пересчитывать; новое сопоставление применяется при последующем распознавании.
