# Дневник: архитектура изменения

## Architecture Overview

Стиль остаётся Distributed Monolith (Monorepo), Next.js web и Fastify API.
Нового сервиса, маршрута, таблицы, брокера, кэша или npm зависимости не требуется.
Основа — существующие чтение дня и защищённая выдача нормализованного изображения.

```mermaid
flowchart LR
    Browser[Браузер/PWA/TMA: Diary] -->|Cookie: GET diary| API[Fastify API]
    API -->|один read-only snapshot| DB[(PostgreSQL: diary + metadata)]
    Browser -->|Cookie: GET scan/photo| Photo[Существующий защищённый маршрут]
    Photo -->|авторизация до storage| S3[Существующее приватное S3]
    Browser -->|одна ссылка| Result[Существующий result screen]
```

## Component Breakdown и владение файлами

| Единица | Собственность | Зависимость и проверка |
|---|---|---|
| API | `apps/api/src/diary/get-diary-day.ts`, `apps/api/src/routes/diary.ts`, относящиеся типы/новые контрактные тесты | возвращает согласованный nullable photo_url; реальный PostgreSQL и storage spy |
| Frontend | `apps/web/app/diary/*`, только scoped дополнения `apps/web/app/globals.css`, относящиеся UI тесты | optional nullable photo_url совместим со старымAPI; SSR и browser fixtures |
| QA/review | независимые тестовые сценарии и отчёты, без параллельной правки файлов implementer | проверяет соответствие макету, безопасность, связку API→UI |
| Integration owner | общие документы, сборка/выпуск/чеки; shared manifests при доказанной необходимости | объединяет только проверенные commits и файловые receipts |

API и frontend могут реализовываться параллельно после VALIDATE на общем контракте.
QA запускается на объединённой ревизии; независимый code-reviewer не подменяется автором.
Каждая единица получает RUN_ID, уникальные WORK_UNIT_ID и абсолютный TRACE_PATH;
координатор проверяет непустую обычную не-symlink квитанцию после запуска с terminal status
до интеграции. Финальный chat-ответ не заменяет файл.

## Technology Stack

| Layer | Technology | Rationale |
|---|---|---|
| Frontend | существующие React/Next.js, локальный CSS | сохраняет общий PWA/TMA клиент и шрифты; без сторонней UI загрузки |
| Backend | существующие TypeScript/Fastify | расширение существующего DTO |
| Database | PostgreSQL, REPEATABLE READ READ ONLY | список/итоги/стрик и metadata одного снимка |
| Cache / Queue | новых нет | день не является распознаванием |
| Infrastructure | существующие Docker Compose/Caddy | same-origin путь не требует новых портов/CORS/CSP исключений |

## Data Architecture

Физическая схема не меняется. Логические значения определены только в `02_pseudocode.md`.
Чтение связывает diary_entry.recognition_id → recognition.id → recognition.photo_id → photo.id
через LEFT JOIN; отсутствие изображения не исключает запись. owner/date/deleted_at предикат
остаётся на diary_entry. Допустимость фото дополнительно ограничивается текущей политикой
владения recognition и активностью сохранённого account. Результат JOIN не сериализует ключи
бакета и account/device identifiers. `photo_url` — вычисляемый DTO, не новая колонка.
Дневные числа читаются из существующих snapshot-полей diary_entry, не из живого food_item.

## Security Architecture

Owner определяется из серверной сессии. Чужой/неактивный снимок не раскрывается;
GET фото выполняет авторизацию снова до storage даже при ранее полученном пути.
Фронт принимает только ожидаемый same-origin путь для recognition_id и корректно обрабатывает
позднюю очистку/отзыв. Нет подписанных S3 URL, новых cookie, токенов, аналитики или журналирования
фотографий/содержимого питания. Исходные consent, erasure, TTL и приватность дневника сохраняются.
Согласие перед записью по ADR-009 не заменяется чтением локальной подсказки.

## External Dependencies

Новые внешние способности не добавляются. Сам запрос списка дня обращается только к PostgreSQL,
не к S3/модели/Telegram. Браузерный GET изображения использует уже существующий локальный
`apps/api/src/routes/scans-photo.ts` и `apps/api/src/photo/photo-url.ts` с имеющимся PhotoStorage.
Это унаследованный проверяемый контракт исходников, а не утверждение о новой способности провайдера.
Изменять SDK, presigning, конфигурацию Cloud.ru или публичность бакета для превью не требуется.
Новая интеграция потребовала бы отдельной строки с первичными доказательствами и валидации.

## Reconciliation with Pseudocode

Расхождений с `02_pseudocode.md` не найдено. Сверены сущности: DiaryEntry,
RecognitionPhotoMetadata, DiaryDayResponseEntry, DiaryDayState; алгоритмы:
ReadOwnedDayWithPhotoMetadata, LoadLatestMoscowDay, RenderActualDaySummary,
RenderProtectedPhotoOrFallback, OpenMealResultAccessibly, RenderExplicitDiaryState.
Вычисляемое поле DTO не выдаётся за колонку БД; состояния UI не создают новую таблицу.
Активность владельца и file_state проверяются до выдачи пригодного photo_url, сам путь
не означает успех последующей загрузки. Дополнительного внешнего I/O в read transaction нет.

## Scalability Considerations

Количество SQL-запросов не становится O(n) по числу превью; JOIN следует существующим ключам.
Фото загружаются браузером отдельно от day JSON; фиксированные размеры и допустимая lazy loading
предотвращают скачок карточек. Предельная пропускная способность не заявляется без замера.
Новые индексы/миграции добавляются только при доказанной необходимости, не для косметического UI.

## Architectural Decisions

Новый ADR не требуется: повторно используются ADR-001 (сохранённые числа), ADR-002 (общий клиент),
ADR-009 (приватный дневник/согласие), ADR-010 (отделённая жизнь фото и чисел) и текущий protected
photo proxy. Обоснование и альтернативы записаны в OpenSpec design.md; срок хранения не меняется.
