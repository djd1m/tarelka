# Дневник: алгоритмы и потоки данных

Роли: Specification = `01_specification.md`; Architecture = `03_architecture.md`.
Это уточнение чтения/отображения существующих данных, не новая доменная модель.

## Data Structures

- `DiaryEntry`: существующий `id: UUID`, `recognition_id: UUID`, `owner_key: UUID`,
  `eaten_on: CalendarDate`, `created_at: Timestamp`, `meal_slot`, `items`, четыре сохранённых
  числа и `deleted_at: Timestamp | null`. Схема хранения не меняется.
- `RecognitionPhotoMetadata`: существующий `recognition.id: UUID`, `account_id: UUID | null`,
  `device_session_id: UUID`, `photo_id: UUID | null`, `created_at: Timestamp`;
  существующая `photo.id: UUID`, `normalized_object_key: string | null`, `file_state`,
  `created_at: Timestamp`. Имена физической схемы проверяются реализацией; новые колонки не создаются.
- `DiaryDayResponseEntry`: существующий публичный DTO плюс `photo_url: string | null`.
  В клиентском типе поле может отсутствовать для совместимости со старым API.
  `owner_key`, ключи объектов и внутренние адреса не сериализуются.
- `DiaryDayState`: существующее объединение loading/ok/error/invalid_date; у loader есть
  generation и AbortController, у миниатюры локальное failed состояние для текущего URL.
  UI состояния не являются сущностями БД и не получают выдуманные id/created_at.

## Core Algorithms

### Algorithm: ReadOwnedDayWithPhotoMetadata

REQUIREMENT: `FR-diary-dark-theme-1`
REQUIREMENT: `NFR-diary-dark-theme-1`
REQUIREMENT: `AC-diary-dark-theme-1`
REQUIREMENT: `AC-diary-dark-theme-2`
REALISES: SC-DD-1, SC-DD-2
INPUT: серверная сессия; строка даты.
OUTPUT: существующий конверт дня с nullable `photo_url`, либо существующая ошибка.
STEPS:
1. Определить owner только из сессии. IF сессии нет THEN RETURN 401.
2. Выполнить существующую календарную/MSK проверку. IF дата непригодна THEN RETURN 422.
3. Открыть существующую `REPEATABLE READ READ ONLY` транзакцию.
4. Выбрать неудалённые diary_entry по owner/date; LEFT JOIN metadata recognition/photo.
   Не использовать JOIN, который удалит из списка запись без изображения.
5. Для каждой строки IF метаданные подтверждают разрешённое владение и нормализованное фото
   present THEN установить `/api/v1/scans/<recognition_id>/photo`; ELSE установить null.
   Не делать HEAD/GET/presign в этом цикле. Предикат не разрешает фото чужого/неактивного владельца.
6. Прочитать неизменённые итоги и стрик в той же транзакции; COMMIT; RETURN DTO.
7. Отдельный GET фото по-прежнему проверяет активного вызывающего, владение и активность
   сохранённого владельца ДО обращения к storage. IF отказ THEN RETURN прежний 404 без storage.
COMPLEXITY: O(n) по записям дня; число SQL-запросов не увеличивается на n.

### Algorithm: LoadLatestMoscowDay

REQUIREMENT: `FR-diary-dark-theme-2`
REQUIREMENT: `AC-diary-dark-theme-3`
REALISES: SC-DD-3
INPUT: выбранная календарная дата; текущее время; события смены/размонтирования.
OUTPUT: состояние только последнего запроса.
STEPS:
1. После mount определить today по Europe/Moscow; избежать SSR/client рассогласования.
2. IF новая дата пуста/будущая/вне допустимого диапазона THEN не отправлять её как валидный день.
3. На смену дня отменить предыдущий запрос, увеличить generation, установить loading.
4. Выполнить существующий loader с прежним восстановлением сессии один раз при 401.
5. IF ответ относится к текущей generation THEN установить соответствующее состояние;
   ELSE игнорировать поздний ответ/ошибку старого запроса.
6. При размонтировании отменить запрос. RETURN текущее состояние; кнопка вперёд disabled на today.
COMPLEXITY: O(1) на смену дня, кроме чтения ответа.

### Algorithm: RenderActualDaySummary

REQUIREMENT: `FR-diary-dark-theme-3`
REQUIREMENT: `NFR-diary-dark-theme-2`
REQUIREMENT: `AC-diary-dark-theme-4`
REALISES: SC-DD-4
INPUT: подтверждённый ответ дня и утверждённые визуальные источники.
OUTPUT: тёмный адаптивный дневник с фактическими числами.
STEPS:
1. Отрисовать итоги API и существующий нейтральный стрик, не вводить цель/время еды.
2. Применить scoped CSS дневника: явные filled/outlined действия, спокойные метрики,
   видимый focus, область касания не меньше44px и перенос длинных строк.
3. Для блюда вывести сохранённые подписи/числа; IF массы всех соответствующих позиций
   пригодны THEN можно вывести их сумму; ELSE не выводить выдуманную общую массу/0г.
4. Сохранить доступную структуру заголовков/подписей; RETURN view, пригодный для проверки
   контраста и переполнения на заданных ширинах.
COMPLEXITY: O(n + k), где k — позиции сохранённых блюд.

### Algorithm: RenderProtectedPhotoOrFallback

REQUIREMENT: `FR-diary-dark-theme-4`
REQUIREMENT: `AC-diary-dark-theme-5`
REQUIREMENT: `AC-diary-dark-theme-6`
REALISES: SC-DD-5, SC-DD-6
INPUT: recognition_id, optional nullable photo_url, событие загрузки/ошибки.
OUTPUT: миниатюра либо нейтральная заглушка фиксированного размера.
STEPS:
1. IF URL отсутствует/null или не является ожидаемым путём своего recognition_id
   THEN RETURN заглушку, не запрашивая сторонний адрес.
2. Отобразить img с фиксированной областью, безопасной подписью, object-fit как в макете.
3. IF изображение загрузилось THEN оставить фото.
4. ELSE скрыть сломанное img и показать заглушку без повторного бесконечного запроса.
5. При смене URL/записи сбросить локальную ошибку соответствующим ключом/состоянием.
6. RETURN фото/заглушку; ссылка и сохранённые числа работают независимо от состояния img.
COMPLEXITY: O(1) на карточку, кроме существующего GET байтов.

### Algorithm: OpenMealResultAccessibly

REQUIREMENT: `FR-diary-dark-theme-5`
REQUIREMENT: `AC-diary-dark-theme-7`
REALISES: SC-DD-7
INPUT: запись с recognition_id, клавиатура или касание.
OUTPUT: переход к существующему результату.
STEPS:
1. Обернуть содержимое карточки ровно одним anchor на `/result/<recognition_id>`.
2. Дать осмысленное доступное название, видимый focus и читаемый признак перехода;
   внутри не создавать вложенных интерактивных узлов.
3. IF пользователь активирует ссылку Enter/касанием THEN выполнить стандартную навигацию.
4. Оставить дальнейшие действия существующему экрану результата; RETURN переход.
COMPLEXITY: O(1).

### Algorithm: RenderExplicitDiaryState

REQUIREMENT: `FR-diary-dark-theme-6`
REQUIREMENT: `AC-diary-dark-theme-8`
REALISES: SC-DD-8
INPUT: state loader, local consent status, selected date.
OUTPUT: соответствующее доступное состояние.
STEPS:
1. IF loading THEN показать статус загрузки без подмены данными другого дня.
2. ELSE IF error/invalid_date THEN показать честную ошибку и доступный подходящий выход/повтор.
3. ELSE IF entries пусты THEN показать пустой день, объяснение «в дневник» и переход к камере.
4. ELSE показать реальные записи и итоги.
5. IF consent declined THEN сохранить подсказку и переход к согласию; не создавать записи.
6. RETURN состояние; никаких демонстрационных данных в runtime.
COMPLEXITY: O(1) для выбора состояния, O(n) для списка.

## API Contracts

GET `/api/v1/diary?date=YYYY-MM-DD`, Cookie `n4_session` (фактическая аутентификация;
Bearer не вводится). Body отсутствует. 200: прежние `data.date`, `entries`, `totals`,
`by_meal`, `streak` и `meta.request_id/timezone`; entries содержат `photo_url: string|null`.
401 unauthenticated, 422 invalid_date и существующий error-конверт сохраняются.
GET `/api/v1/scans/:id/photo` не меняется: защищённая выдача image/jpeg либо прежний отказ;
путь не является публичной ссылкой. PATCH diary/confirm/set_portion/delete не меняются.

## State Transitions

```mermaid
stateDiagram-v2
    [*] --> Loading
    Loading --> Day: current response
    Loading --> Empty: current empty response
    Loading --> Error: current error
    Loading --> InvalidDate: current invalid date
    Day --> Loading: select date
    Empty --> Loading: select date
    Error --> Loading: retry or select date
    InvalidDate --> Loading: valid date
    state Day {
        [*] --> PhotoPending
        PhotoPending --> PhotoVisible: load
        PhotoPending --> PhotoFallback: error or no URL
    }
```

## Scenario Coverage

Scenarios in `01_specification.md`: 8 · claimed by an algorithm: 8.

Not claimed by any algorithm:

none

Claimed by an algorithm but absent from Specification.md:

none

| Scenario | Algorithm |
|---|---|
| SC-DD-1 | ReadOwnedDayWithPhotoMetadata |
| SC-DD-2 | ReadOwnedDayWithPhotoMetadata |
| SC-DD-3 | LoadLatestMoscowDay |
| SC-DD-4 | RenderActualDaySummary |
| SC-DD-5 | RenderProtectedPhotoOrFallback |
| SC-DD-6 | RenderProtectedPhotoOrFallback |
| SC-DD-7 | OpenMealResultAccessibly |
| SC-DD-8 | RenderExplicitDiaryState |

## Error Handling Strategy

Некорректная дата → существующий422; отсутствующая сессия →401/прежний single retry клиента;
чужой/неактивный кадр → существующий404 до storage; очищенное/пропавшее фото →fallback;
сбой дня →честный error UI; устаревший запрос →ignore. Ошибки не превращаются в пустой
успешный день, а медиа-ошибка не удаляет сохранённые числа.
