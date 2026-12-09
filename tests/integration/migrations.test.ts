// Миграции на НАСТОЯЩЕМ PostgreSQL (AC-foundation-4).
//
// Каждый прогон создаёт СВОЮ базу и удаляет её: «14 таблиц созданы» на базе, где они уже
// были, доказывает только то, что их кто-то когда-то создал.

import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { MIGRATIONS_DIRECTORY, runMigrations } from '@n4/db';
import { requireDatabaseUrl } from '../helpers/db.js';

const CANON_TABLES = [
  'account', 'device_session', 'photo', 'recognition', 'food_item', 'food_synonym',
  'diary_entry', 'share_card', 'partner', 'partner_code', 'attribution',
  'scan_quota_counter', 'pro_interest', 'growth_event',
];

const scratchName = `n4_migrations_${Date.now()}`;
let scratchUrl = '';
let admin: pg.Client;

async function connectScratch(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: scratchUrl });
  await client.connect();
  return client;
}

beforeAll(async () => {
  const base = requireDatabaseUrl();
  admin = new pg.Client({ connectionString: base });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${scratchName}`);
  const url = new URL(base);
  url.pathname = `/${scratchName}`;
  scratchUrl = url.toString();
  // Роли — объекты кластера, они уже существуют; отдельной базе нужны только гранты.
  const scratch = await connectScratch();
  await scratch.query('GRANT CREATE, TEMPORARY ON DATABASE ' + scratchName + ' TO n4_migrate');
  await scratch.query('ALTER SCHEMA public OWNER TO n4_migrate');
  await scratch.end();
}, 60_000);

afterAll(async () => {
  await admin.query(`DROP DATABASE IF EXISTS ${scratchName} WITH (FORCE)`);
  await admin.end();
});

describe('миграции', () => {
  it('миграции создают таблицы канона, пять таблиц подписки и расширение pg_trgm', async () => {
    const result = await runMigrations({ databaseUrl: scratchUrl });
    expect(result.applied).toContain('001_init.sql');

    const client = await connectScratch();
    try {
      const tables = await client.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
      );
      const names = tables.rows.map((row) => row.table_name);
      for (const table of CANON_TABLES) expect(names, table).toContain(table);
      // 14 сущностей канона плюс журнал самих миграций плюс `telegram_login_replay`
      // (миграция 004, consent-and-telegram-auth, RV-consent-and-telegram-auth-03 — история
      // использованных подписей initData, не сущность канона) плюс ПЯТЬ таблиц подписки
      // (миграция 010) — и ничего сверх.
      //
      // Расширение канона §4 объявлено ПОПРАВКОЙ в `docs/decisions-owner.md`, а не внесено
      // молча: список остаётся закрытым, и таблица, появившаяся без записи, по-прежнему
      // красит этот тест. Ровно за этим он и написан.
      const SUBSCRIPTION_TABLES = ['subscription', 'payment_intent', 'payment_event', 'payment', 'commission_entry'];
      // 011 (вход по почте) и 012 (уведомления) — расширение канона, объявленное в
      // DEC-A-057/059. Список здесь ЗАКРЫТЫЙ намеренно: молча появившаяся таблица должна
      // ронять этот тест, иначе схема расходится с каноном незаметно.
      // 014/015 operational metering/browser login and approved lifetime trial017.
      // Approved018 mandatory email proof and019 partner first-paid/install decisions.
      // Keep this list closed: an unapproved relation must still fail the inventory check.
      const LATER_TABLES = ['partner_invite', 'notification', 'model_usage_attempt', 'service_event', 'telegram_browser_challenge', 'free_trial_budget', 'free_trial_charge', 'scan_quota_receipt', 'scan_quota_daily_charge',
        'pending_email_registration', 'email_verification_token', 'email_verification_admission',
        'session_install_event', 'partner_first_paid_attribution',
        'payment_dispatch_attempt', 'payment_refund', 'refund_resolution',
        'pwa_installation', 'pwa_preference', 'pwa_schedule', 'pwa_dispatch', 'pwa_mutation_receipt'];
      expect(names.sort()).toEqual(
        [...CANON_TABLES, 'schema_migration', 'telegram_login_replay', ...SUBSCRIPTION_TABLES, ...LATER_TABLES].sort(),
      );

      const extension = await client.query("SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'");
      expect(extension.rowCount).toBe(1);

      // Уникальности, названные критерием приёмки.
      const constraints = await client.query<{ definition: string }>(
        `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE connamespace = 'public'::regnamespace`,
      );
      const definitions = constraints.rows.map((row) => row.definition);
      expect(definitions).toContain('UNIQUE (scope, scope_key, day)');
      expect(definitions).toContain('UNIQUE (device_session_id, idempotency_key)');
      expect(definitions).toContain('UNIQUE (device_session_id)');
      expect(definitions).toContain('UNIQUE (code)');
      expect(definitions).toContain('UNIQUE (source, source_id)');

      // Частичный индекс очереди: без него выборка задания читает таблицу целиком.
      const indexes = await client.query<{ indexdef: string }>("SELECT indexdef FROM pg_indexes WHERE schemaname = 'public'");
      const queueIndex = indexes.rows.map((row) => row.indexdef).find((def) => def.includes('recognition_queue_idx'));
      expect(queueIndex).toMatch(/\(status, leased_until\)/);
      expect(queueIndex).toMatch(/WHERE \(?status = 'queued'/);

      // Закрытые перечисления: ровно столько значений, сколько в каноне.
      const counts = await client.query<{ typname: string; values: number }>(
        `SELECT t.typname, count(*)::int AS values FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid GROUP BY t.typname`,
      );
      const byName = new Map(counts.rows.map((row) => [row.typname, row.values]));
      expect(byName.get('recognition_status')).toBe(4);
      expect(byName.get('quota_scope')).toBe(3);
      expect(byName.get('attribution_status')).toBe(3);
      expect(byName.get('attribution_source')).toBe(3);
      expect(byName.get('growth_event_type')).toBe(6); //019 adds prospective referral_visit.
      expect(byName.get('photo_file_state')).toBe(2);
      expect(byName.get('account_status')).toBe(3);
    } finally {
      await client.end();
    }
  });

  it('повторный прогон миграций применяет ноль файлов', async () => {
    const result = await runMigrations({ databaseUrl: scratchUrl });
    expect(result.applied).toEqual([]);
    expect(result.skipped).toContain('001_init.sql');
  });

  it('вторая строка scan_quota_counter с тем же ключом отбивается базой', async () => {
    const client = await connectScratch();
    try {
      const insert = `INSERT INTO scan_quota_counter (scope, scope_key, day, used, "limit")
                      VALUES ('global', 'all', current_date, 1, 3000)`;
      await client.query(insert);
      // Единственность обеспечивает БАЗА, а не код: без ограничения два процесса завели бы
      // два счётчика на один ключ и оба остались бы ниже потолка.
      await expect(client.query(insert)).rejects.toMatchObject({ code: '23505' });
    } finally {
      await client.end();
    }
  });

  it('recognition_conflict_choice_check и парный CHECK отбиваются базой (source-and-correct, DEC-A-023)', async () => {
    const client = await connectScratch();
    try {
      const session = await client.query<{ id: string }>(
        `INSERT INTO device_session (cookie_token_hash, ip_prefix, anonymous_diary_expires_at)
         VALUES ('test-hash-conflict-choice', '203.0.113.0', now() + interval '1 day')
         RETURNING id`,
      );
      const deviceSessionId = session.rows[0]?.id;
      expect(deviceSessionId).toBeDefined();

      // Единственное допустимое значение — 'take_db' (DEC-A-023): БАЗА, а не только код,
      // отвергает 'model' — значение, отвергнутое координатором именно затем, чтобы оценка
      // модели не стала источником числа через маршрут правки.
      await expect(
        client.query(`INSERT INTO recognition (device_session_id, conflict_choice) VALUES ($1, 'model')`, [deviceSessionId]),
      ).rejects.toMatchObject({ constraint: 'recognition_conflict_choice_check' });

      // Парный CHECK: выбор без времени — тоже полуправда, которую база не пропускает.
      await expect(
        client.query(`INSERT INTO recognition (device_session_id, conflict_choice) VALUES ($1, 'take_db')`, [deviceSessionId]),
      ).rejects.toMatchObject({ constraint: 'recognition_conflict_choice_pair' });

      // Валидная пара — принимается без ошибок.
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO recognition (device_session_id, conflict_choice, conflict_choice_at) VALUES ($1, 'take_db', now()) RETURNING id`,
        [deviceSessionId],
      );
      expect(inserted.rows[0]?.id).toBeDefined();
    } finally {
      await client.end();
    }
  });

  it('изменённый после применения файл миграции валит раннер', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'n4-migrations-'));
    await cp(MIGRATIONS_DIRECTORY, directory, { recursive: true });

    const second = `n4_checksum_${Date.now()}`;
    await admin.query(`CREATE DATABASE ${second}`);
    const url = new URL(requireDatabaseUrl());
    url.pathname = `/${second}`;
    const secondUrl = url.toString();
    const prep = new pg.Client({ connectionString: secondUrl });
    await prep.connect();
    await prep.query(`GRANT CREATE, TEMPORARY ON DATABASE ${second} TO n4_migrate`);
    await prep.query('ALTER SCHEMA public OWNER TO n4_migrate');
    await prep.end();

    try {
      await runMigrations({ databaseUrl: secondUrl, directory });

      const file = path.join(directory, '001_init.sql');
      const original = await readFile(file, 'utf8');
      await writeFile(file, `${original}\n-- правка после применения\n`, 'utf8');

      // Молчаливое переприменение запрещено: схема и журнал разошлись бы без следа.
      await expect(runMigrations({ databaseUrl: secondUrl, directory })).rejects.toThrow(/изменён после применения/);
    } finally {
      await admin.query(`DROP DATABASE IF EXISTS ${second} WITH (FORCE)`);
    }
  }, 60_000);

  // AC-share-card-and-growth-events-16: миграция 007 добавляет UNIQUE(recognition_id) на
  // share_card, применённая на ПУСТОЙ базе (scratchName выше уже применил все миграции) —
  // повторный прогон применяет ноль файлов, ограничение существует и отбивает вторую INSERT
  // на БАЗЕ, а не в коде.
  it('AC-16: share_card_recognition_id_unique существует и отбивает вторую строку с тем же recognition_id НА УРОВНЕ БАЗЫ', async () => {
    const client = await connectScratch();
    try {
      const constraints = await client.query<{ definition: string }>(
        `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname = 'share_card_recognition_id_unique'`,
      );
      expect(constraints.rows[0]?.definition).toBe('UNIQUE (recognition_id)');

      const session = await client.query<{ id: string }>(
        `INSERT INTO device_session (cookie_token_hash, ip_prefix, anonymous_diary_expires_at) VALUES ('h-ac16', '203.0.113.0/24', now() + interval '7 days') RETURNING id`,
      );
      const recognition = await client.query<{ id: string }>(
        `INSERT INTO recognition (device_session_id, status) VALUES ($1, 'done') RETURNING id`,
        [session.rows[0]!.id],
      );
      const recognitionId = recognition.rows[0]!.id;
      const insert = `INSERT INTO share_card (owner_key, recognition_id, object_key) VALUES ($1, $2, 'card-a')`;
      await client.query(insert, [session.rows[0]!.id, recognitionId]);
      await expect(client.query(insert, [session.rows[0]!.id, recognitionId])).rejects.toMatchObject({ code: '23505' });
    } finally {
      await client.end();
    }
  });
});
