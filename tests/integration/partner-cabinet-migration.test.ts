import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { DbPool } from '@n4/db';
import { migratedPool } from '../helpers/db.js';
let pool: DbPool;
beforeAll(async () => { pool = await migratedPool('n4-partner-migration-fixture'); });
afterAll(async () => { await pool.end(); });

it('AC10 migration preserves historical ledger events unique locks and unknown conflicts', async () => {
  const migration = await readFile(new URL('../../packages/db/migrations/019_partner_cabinet_fixes.sql', import.meta.url), 'utf8');
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    // Disposable synthetic pre-migration schema, never an existing application relation.
    await db.query(`CREATE SCHEMA partner_old_fixture; SET LOCAL search_path=partner_old_fixture;
      CREATE TYPE growth_event_type AS ENUM ('install','activation','card_view');
      CREATE TABLE account(id uuid PRIMARY KEY);
      CREATE TABLE device_session(id uuid PRIMARY KEY);
      CREATE TABLE partner(id uuid PRIMARY KEY);
      CREATE TABLE subscription(id uuid PRIMARY KEY,account_id uuid,commission_partner_id uuid);
      CREATE TABLE payment(id uuid PRIMARY KEY,account_id uuid,status text);
      CREATE TABLE growth_event(id uuid PRIMARY KEY,device_session_id uuid,created_at timestamptz,type growth_event_type,partner_code_id uuid);
      CREATE TABLE commission_entry(id uuid PRIMARY KEY,partner_id uuid,created_at timestamptz,amount_minor int);`);
    const accounts = Array.from({ length: 4 }, () => randomUUID()), partners = [randomUUID(), randomUUID()], session = randomUUID();
    for (const id of accounts) await db.query('INSERT INTO account VALUES($1)', [id]);
    for (const id of partners) await db.query('INSERT INTO partner VALUES($1)', [id]);
    await db.query('INSERT INTO device_session VALUES($1)', [session]);
    // A=one known lock, B=historical paid with no lock, C=conflicting locks, D=unpaid.
    await db.query(`INSERT INTO subscription VALUES($1,$2,$3),($4,$5,$6),($7,$5,$3)`, [randomUUID(), accounts[0], partners[0], randomUUID(), accounts[2], partners[1], randomUUID()]);
    for (const account of accounts.slice(0, 3)) await db.query(`INSERT INTO payment VALUES($1,$2,'succeeded')`, [randomUUID(), account]);
    for (let i = 0; i < 2; i++) await db.query(`INSERT INTO growth_event VALUES($1,$2,now(),'install',NULL)`, [randomUUID(), session]);
    await db.query('INSERT INTO commission_entry VALUES($1,$2,now(),12345)', [randomUUID(), partners[0]]);
    const eventsBefore = (await db.query('SELECT * FROM growth_event ORDER BY id')).rows;
    const ledgerBefore = (await db.query('SELECT * FROM commission_entry')).rows;
    await db.query(migration);
    const decisions = (await db.query('SELECT account_id,partner_id,decision FROM partner_first_paid_attribution')).rows;
    expect(decisions).toEqual(expect.arrayContaining([
      { account_id: accounts[0], partner_id: partners[0], decision: 'fixed' },
      { account_id: accounts[1], partner_id: null, decision: 'legacy_unresolved' },
      { account_id: accounts[2], partner_id: null, decision: 'legacy_unresolved' },
    ]));
    expect(decisions).toHaveLength(3);
    expect((await db.query('SELECT * FROM session_install_event')).rowCount).toBe(1);
    expect((await db.query('SELECT * FROM growth_event ORDER BY id')).rows).toEqual(eventsBefore);
    expect((await db.query('SELECT * FROM commission_entry')).rows).toEqual(ledgerBefore);
    expect((await db.query(`SELECT has_table_privilege('n4_app','partner_first_paid_attribution','UPDATE') u,
      has_table_privilege('n4_app','partner_first_paid_attribution','DELETE') d`)).rows[0]).toEqual({ u: false, d: false });
  } finally { await db.query('ROLLBACK'); db.release(); }
});
