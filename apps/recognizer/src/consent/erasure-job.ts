// RunErasureJob (FR-consent-and-telegram-auth-10/11, NFR-consent-and-telegram-auth-2).
//
// Почасовой планировщик — как `PurgeExpiredPhotos` (`scan-pipeline`, ещё не реализована), но
// раз в час: дедлайн 72 ч допускает часовое разрешение без риска просрочки. КАЖДЫЙ аккаунт —
// своя единица работы: сбой при удалении объекта фото одного владельца не блокирует остальных
// аккаунтов батча (04_refinement.md, Edge Cases Matrix).
//
// Правка по review-report.md:
//   RV-consent-and-telegram-auth-01 (blocker) — `diary_entry` и `share_card` ссылаются на
//   `recognition` через `ON DELETE RESTRICT` (миграция 001). Прежний порядок удалял
//   `recognition` МЕЖДУ `diary_entry` и `share_card` — аккаунт хотя бы с одной ещё не удалённой
//   карточкой получал ошибку внешнего ключа на КАЖДОМ прогоне и оставался `erasing` навсегда.
//   Порядок теперь: `diary_entry`, ЗАТЕМ `share_card` (обе ссылки на `recognition` сняты),
//   ЗАТЕМ фотографии в бакете, ЗАТЕМ `recognition` и завершение удаления.
//
//   RV-consent-and-telegram-auth-02 (blocker) — `NOOP_PHOTO_STORE` в проде недопустим: строки
//   удалялись и `account.status = 'erased'` фиксировался в ОДНОЙ транзакции с пометкой фото
//   `purged`, ДО того как объект физически удалён из бакета; сбой `purgeObject` был
//   невосстановим штатным повтором, потому что следующий батч аккаунт `erased` больше не
//   выбирает. Теперь: (1) дневник и карточки удаляются короткой транзакцией;
//   recognition сохраняет подтверждённое владение до удаления файлов, даже после logout;
//   (2) фотографии purge'атся ПО ОДНОЙ, вне транзакции, и `file_state`
//   переводится в `purged` СРАЗУ после подтверждённого `purgeObject` — если удаление конкретного
//   объекта не удалось, эта строка `photo` остаётся `present` и будет выбрана СЛЕДУЮЩИМ
//   прогоном (переспрос идёт заново по `file_state = 'present'`, а не по заранее собранному
//   списку); (3) `account.status = 'erased'` и обнуление `device_session.account_id`
//   фиксируются ТОЛЬКО когда для аккаунта не осталось ни одной `present`-фотографии — коммит
//   `erased` строго ПОСЛЕ подтверждённого удаления объектов, не раньше.

import { erasePwaForAccount, revokePwaForIdentity, scrubPaymentDispatchForErasure, lockIdentityParticipants, lockScanBudget, withTransaction, type DbPool } from '@n4/db';
import type { Logger } from '@n4/shared';

export interface PhotoStorePort {
  /** Отсутствие объекта — тоже успех (как `PurgeExpiredPhotos`): цель — отсутствие файла. */
  purgeObject(objectKey: string): Promise<void>;
}

/**
 * Заглушка ТОЛЬКО для тестов, которым настоящий бакет не нужен (например, юнит-проверки самого
 * `runErasureJob`, не завязанные на RV-02). В РАБОЧЕМ процессе используется `MinioPhotoStore`
 * (`../storage/photo-store-minio.ts`) — см. `bootstrap.ts`.
 */
export const NOOP_PHOTO_STORE: PhotoStorePort = {
  async purgeObject(): Promise<void> {
    // Намеренно пусто — только для тестов, не для прода (RV-02).
  },
};

const BATCH_SIZE = 50;
// RV-consent-and-telegram-auth-07 (третий обзор): предохранитель против бесконечного цикла
// страниц — на практике `erasing`-аккаунтов на порядки меньше; 200 страниц (10 000 аккаунтов
// за один часовой прогон) — заведомо недостижимый в этом продукте потолок, а не рабочий лимит.
const MAX_PAGES = 200;

export interface RunErasureJobOptions {
  readonly pool: DbPool;
  readonly photoStore: PhotoStorePort;
  readonly logger: Logger;
  readonly now?: () => Date;
}

export interface ErasureJobResult {
  readonly erased: number;
  readonly skippedActiveScan: number;
  /** Дневник/карточки удалены; recognition сохраняет владение для повтора purge. */
  readonly incomplete: number;
}

interface PhotoRow {
  readonly id: string;
  readonly object_key: string;
  /**
   * НОРМАЛИЗОВАННАЯ копия (`scan-pipeline`, `photo/normalize.ts`) — ВТОРОЙ объект того же
   * снимка в том же бакете. Найдено СЛИЯНИЕМ: эразура писалась, когда нормализации в дереве
   * ветки не было, и удаляла только оригинал; после слияния каждое распознавание создаёт
   * копию, и аккаунт объявлялся `erased`, а изображение тарелки физически ОСТАВАЛОСЬ в
   * бакете. Это ровно тот отказ, против которого написан RV-consent-and-telegram-auth-02,
   * вернувшийся через стык. `PurgeExpiredPhotos` удаляет оба ключа с самого начала —
   * здесь то же правило.
   */
  readonly normalized_object_key: string | null;
}

export async function runErasureJob(options: RunErasureJobOptions): Promise<ErasureJobResult> {
  const { pool, photoStore, logger } = options;
  const now = options.now ?? (() => new Date());

  let erased = 0;
  let skippedActiveScan = 0;
  let incomplete = 0;

  // RV-consent-and-telegram-auth-07 (третий обзор): раньше КАЖДЫЙ прогон выбирал одни и те же
  // первые 50 аккаунтов (`ORDER BY deletion_requested_at LIMIT 50`, без учёта уже обработанных
  // в ЭТОМ прогоне). Если все 50 пропускались активным сканом или падали на удалении, 51-й
  // готовый аккаунт не обрабатывался НИКОГДА — дедлайн чужих зависших задач блокировал его
  // навсегда. Теперь батч — СТРАНИЦЫ: каждая следующая страница исключает `id`, уже увиденные в
  // ЭТОМ прогоне (`seen`, а не `OFFSET` — множество `status = 'erasing'` меняется ВНУТРИ цикла
  // по мере коммита `erased`, и `OFFSET` над меняющимся множеством молча пропустил бы строки).
  // Пропущенные/сбойные аккаунты остаются `erasing` и попадают в СЛЕДУЮЩУЮ страницу этого же
  // прогона наравне с ещё не увиденными — цикл заканчивается, когда страница вернула МЕНЬШЕ
  // `BATCH_SIZE` строк (учтены уже все) либо страниц набралось `MAX_PAGES` (предохранитель).
  const seen = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const batch =
      seen.size === 0
        ? await pool.query<{ id: string }>(`SELECT id FROM account WHERE status = 'erasing' ORDER BY deletion_requested_at LIMIT $1`, [
            BATCH_SIZE,
          ])
        : await pool.query<{ id: string }>(
            `SELECT id FROM account WHERE status = 'erasing' AND id != ALL($2::uuid[]) ORDER BY deletion_requested_at LIMIT $1`,
            [BATCH_SIZE, Array.from(seen)],
          );

    if (batch.rows.length === 0) break;
    for (const row of batch.rows) seen.add(row.id);

    for (const row of batch.rows) {
      const accountId = row.id;
      try {
        // Попытка уже оплачена (счёт по попыткам, FR-consent-and-telegram-auth-11): аккаунт с
        // активным сканом ПРОПУСКАЕТСЯ в этом прогоне, не является ошибкой, не блокирует батч.
        // RV-06: после входа через Telegram анонимные `recognition` переносятся на аккаунт
        // (`account_id` заполняется в `TelegramLogin`). Старые загрузки после входа
        // могли остаться с NULL: их защищает та же подтверждённая привязка сессии.
        const active = await pool.query<{ id: string }>(`SELECT r.id FROM recognition r
          WHERE (r.account_id = $1 OR (r.account_id IS NULL AND r.device_session_id IN (SELECT id FROM device_session WHERE account_id=$1)))
            AND r.status = 'queued'`, [
          accountId,
        ]);
        if ((active.rowCount ?? 0) > 0) {
          skippedActiveScan += 1;
          continue;
        }
  
        // Шаг 1 — удалить дневник/карточки, сохранив durable-связь recognition→photo.
        // Старую NULL-привязку фиксируем до внешнего purge: logout во время сети
        // не должен лишить следующий прогон возможности найти оставшийся файл.
        await withTransaction(pool, async (client) => {
          await lockScanBudget(client);
          await lockIdentityParticipants(client, { accountIds: [accountId], includeAccountSessions: true });
          await client.query(`SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE`, [accountId]);
          await revokePwaForIdentity(client, { accountIds: [accountId], reason: 'erased' });
          await client.query(`UPDATE recognition r SET account_id=$1 WHERE r.account_id IS NULL
            AND r.device_session_id IN (SELECT id FROM device_session WHERE account_id=$1)`, [accountId]);
          await client.query(`DELETE FROM telegram_browser_challenge WHERE device_session_id IN (SELECT id FROM device_session WHERE account_id=$1)`, [accountId]);
          await client.query(`DELETE FROM diary_entry WHERE owner_key = $1`, [accountId]);
          await client.query(`DELETE FROM share_card WHERE owner_key = $1`, [accountId]);
        });
  
        // Шаг 2 — фотографии, ПО ОДНОЙ, вне транзакции (сетевой вызов не держит соединение пула).
        // Переспрашивается ЗАНОВО на каждом прогоне: уже помеченные `purged` не попадут в выборку,
        // что и делает шаг РЕЗЮМИРУЕМЫМ после частичного сбоя (RV-02).
        const pending = await pool.query<PhotoRow>(
          `SELECT p.id, p.object_key, p.normalized_object_key FROM photo p
           WHERE p.file_state = 'present'
             AND (EXISTS (SELECT 1 FROM recognition r WHERE r.photo_id=p.id AND r.account_id=$1)
               OR p.device_session_id IN (SELECT id FROM device_session WHERE account_id=$1))
             AND NOT EXISTS (SELECT 1 FROM recognition r WHERE r.photo_id=p.id AND r.account_id IS NOT NULL AND r.account_id<>$1)`,
          [accountId],
        );
  
        let allPurged = true;
        for (const photo of pending.rows) {
          try {
            await photoStore.purgeObject(photo.object_key);
            // Отметка `purged` ставится ТОЛЬКО после обоих объектов: если второй вызов упал,
            // строка обязана остаться `present` и попасть в выборку следующего прогона.
            if (photo.normalized_object_key !== null) await photoStore.purgeObject(photo.normalized_object_key);
            await pool.query(`UPDATE photo SET file_state = 'purged' WHERE id = $1`, [photo.id]);
          } catch (error) {
            allPurged = false;
            logger.error('photo_purge_failed', {
              account_id: accountId,
              object_key: photo.object_key,
              message: (error as Error).message,
            });
            // Продолжаем с ОСТАЛЬНЫМИ фотографиями этого аккаунта — один упавший объект не
            // должен помешать удалить остальные; аккаунт всё равно останется `erasing`.
          }
        }
  
        if (!allPurged) {
          // Коммит `erased` ЗАПРЕЩЁН, пока остаётся хоть одна `present`-фотография (RV-02):
          // следующий часовой прогон повторит попытку ИМЕННО для оставшихся объектов.
          incomplete += 1;
          logger.warn('erasure_job_account_incomplete', { account_id: accountId, reason: 'photo_purge_pending' });
          continue;
        }
  
        // Шаг 3 — ТОЛЬКО теперь, когда фотографий `present` для аккаунта не осталось: обнулить
        // сессии и зафиксировать `erased`.
        await withTransaction(pool, async (client) => {
          await lockScanBudget(client);
          await lockIdentityParticipants(client, { accountIds: [accountId], includeAccountSessions: true });
          await client.query(`SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE`, [accountId]);
          await scrubPaymentDispatchForErasure(client, accountId);
          while (await erasePwaForAccount(client, accountId) > 0) { /* Finish local erasure before detaching sessions. */ }
          // Resolve recognition references before deleting them: logged-out
          // devices no longer carry account_id, but their attempts still do.
          // Retain anonymous billing totals; unrelated anonymous activity on a
          // formerly linked device must keep its own identity.
          await client.query(`UPDATE service_event
            SET account_id = NULL, device_session_id = NULL, recognition_id = NULL, partner_code_id = NULL
            WHERE account_id = $1 OR device_session_id IN (SELECT id FROM device_session WHERE account_id = $1)
              OR recognition_id IN (SELECT r.id FROM recognition r WHERE r.account_id=$1
                OR (r.account_id IS NULL AND r.device_session_id IN (SELECT id FROM device_session WHERE account_id=$1)))`, [accountId]);
          await client.query(`UPDATE model_usage_attempt SET device_session_id = NULL, recognition_id = NULL
            WHERE device_session_id IN (SELECT id FROM device_session WHERE account_id = $1)
              OR recognition_id IN (SELECT r.id FROM recognition r WHERE r.account_id=$1
                OR (r.account_id IS NULL AND r.device_session_id IN (SELECT id FROM device_session WHERE account_id=$1)))`, [accountId]);
          // Photo purge succeeded. Only now remove its durable account link;
          // legacy session links are still intact until the detach below.
          await client.query(`UPDATE scan_quota_receipt SET device_session_id=NULL, recognition_id=NULL WHERE device_session_id IN (SELECT id FROM device_session WHERE account_id=$1) OR recognition_id IN (SELECT id FROM recognition WHERE account_id=$1)`, [accountId]);
          await client.query(`DELETE FROM recognition r WHERE r.account_id = $1
            OR (r.account_id IS NULL AND r.device_session_id IN (SELECT id FROM device_session WHERE account_id=$1))`, [accountId]);
          await client.query('DELETE FROM email_verification_token WHERE account_id=$1', [accountId]);
          await client.query('UPDATE account SET email_verified_at=NULL WHERE id=$1', [accountId]);
          await client.query(`UPDATE device_session SET account_id = NULL WHERE account_id = $1`, [accountId]);
          await client.query(`UPDATE account SET free_trial_budget_id=NULL, status = 'erased' WHERE id = $1`, [accountId]);
        });
  
        // Аудит БЕЗ персональных данных: числа и идентификатор, не содержимое записей.
        logger.info('account_erased', {
          account_id: accountId,
          purged_photos: pending.rows.length,
          completed_at: now().toISOString(),
        });
        erased += 1;
      } catch (error) {
        // Сбой на ОДНОМ аккаунте не должен блокировать остальные.
        logger.error('erasure_job_account_failed', { account_id: accountId, message: (error as Error).message });
      }
    }

    // Страница вернула МЕНЬШЕ BATCH_SIZE строк — учтены ВСЕ `erasing`-аккаунты, кроме
    // добавившихся уже ПОСЛЕ старта этого прогона (их подхватит следующий часовой запуск).
    if (batch.rows.length < BATCH_SIZE) break;
  }

  return { erased, skippedActiveScan, incomplete };
}
