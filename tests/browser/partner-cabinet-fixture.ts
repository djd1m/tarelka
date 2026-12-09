import { createHash, randomUUID } from 'node:crypto';
import { buildServer } from '../../apps/api/src/server.js';
import { createLogger } from '@n4/shared';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';

/** Synthetic, allowlisted test database only. Never production/provider/sender credentials. */
export async function cabinetBrowserFixture() {
  const pool = await migratedPool('n4-partner-browser');
  await truncateAll(pool);
  async function seed(suffix: number) {
    const accountId = (await pool.query<{ id: string }>('INSERT INTO account(telegram_user_id) VALUES($1) RETURNING id', [910000 + suffix])).rows[0]!.id;
    const token = randomUUID();
    const sessionId = (await pool.query<{ id: string }>(`INSERT INTO device_session(account_id,cookie_token_hash,ip_prefix,anonymous_diary_expires_at)
      VALUES($1,$2,'203.0.113.0/24',now()+interval '7 days') RETURNING id`, [accountId, createHash('sha256').update(token).digest('hex')])).rows[0]!.id;
    const partnerId = (await pool.query<{ id: string }>(`INSERT INTO partner(display_name,contact,account_id) VALUES('Synthetic','qa@example.test',$1) RETURNING id`, [accountId])).rows[0]!.id;
    const code = `BROWSE${suffix}`;
    await pool.query(`INSERT INTO partner_code(partner_id,code) VALUES($1,$2)`, [partnerId, code]);
    return { token, code, partnerId, sessionId };
  }
  const a = await seed(1), b = await seed(2);
  await pool.query(`INSERT INTO partner_code(partner_id,code,status,blocked_reason) VALUES($1,'BLOCKED1','blocked','manual')`, [a.partnerId]);
  await pool.query(`INSERT INTO commission_entry(partner_id,kind,amount_minor,available_at,created_at)
    SELECT $1,'accrual',100,now(), '2026-01-01T00:00:00.123456Z'::timestamptz FROM generate_series(1,205)`, [a.partnerId]);
  await pool.query(`INSERT INTO growth_event(type,device_session_id,partner_code_id)
    SELECT 'referral_visit',$1,pc.id FROM partner_code pc CROSS JOIN generate_series(1,30)
    WHERE pc.partner_id=$2 AND pc.status='active'`, [a.sessionId, a.partnerId]);
  const app = buildServer({ pool, config: { ...testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }), telegramBotToken: '' },
    logger: createLogger({ service: 'browser-qa', sink: () => {} }) });
  await app.ready();
  return { app, pool, a, b, async close() { await app.close(); await pool.end(); } };
}
