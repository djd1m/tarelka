import { createHash, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, lockScanBudget, withTransaction, type DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { createFakePaymentProvider, type FakePaymentProvider } from '../../apps/api/src/payments/fake.js';
import { applyPartnerCode } from '../../apps/api/src/partner/apply-partner-code.js';
import { recordFirstInstall } from '../../apps/api/src/growth/record-install.js';
import { findAttributionForSession, resolveOwnerGrowthContext } from '../../apps/api/src/growth/record-growth-event.js';
import { firstPaidDecision } from '../../apps/api/src/commission/first-paid.js';
import { queryPartnerDashboard } from '../../apps/api/src/partner/dashboard-query.js';
import { appDatabaseUrl, migratedPool, truncateAll } from '../helpers/db.js';
import { seedAccount, seedPartner, seedPartnerCode } from '../helpers/partner.js';
import { testApiConfig } from '../helpers/config.js';
import { makeJpegFixture } from '../helpers/image-fixtures.js';
import { buildMultipartBody } from '../helpers/multipart.js';
import { seedKnownPaymentPurchase } from '../helpers/payment-purchase.js';

let pool: DbPool, app: FastifyInstance, payments: FakePaymentProvider, jpeg: Buffer;
const logger = createLogger({ service: 'partner-test', sink: () => {} });
let counter = 700000;
async function actor() {
  const accountId = await seedAccount(pool, String(++counter));
  const token = randomUUID();
  const sessionId = (await pool.query<{ id: string }>(`INSERT INTO device_session(account_id,cookie_token_hash,ip_prefix,anonymous_diary_expires_at)
    VALUES($1,$2,'203.0.113.0/24',now()+interval '7 days') RETURNING id`, [accountId, createHash('sha256').update(token).digest('hex')])).rows[0]!.id;
  return { accountId, token, sessionId };
}
async function blogger(accountId: string | null = null) {
  const partner = await seedPartner(pool, 'Synthetic blogger', accountId);
  const code = await seedPartnerCode(pool, partner.partnerId, `P${++counter}`);
  return { ...partner, ...code };
}
function read(token: string, suffix = '') { return app.inject({ method: 'GET', url: `/api/v1/partner/earnings${suffix}`, cookies: { n4_session: token } }); }
async function attribute(sessionId: string, codeId: string, status = 'activated') {
  await pool.query(`INSERT INTO attribution(device_session_id,partner_code_id,status,source)
    VALUES($1,$2,$3,'deeplink') ON CONFLICT(device_session_id) DO UPDATE SET partner_code_id=$2,status=$3`, [sessionId, codeId, status]);
}
async function pay(accountId: string, amountMinor = 100000) {
  const { remote } = await seedKnownPaymentPurchase(pool, payments, accountId, 100000, amountMinor);
  return { p: remote, remote };
}
async function endPaidPeriod(accountId: string) {
  await pool.query("UPDATE subscription SET status='expired',current_period_start=clock_timestamp()-interval '31 days',current_period_end=clock_timestamp()-interval '1 second' WHERE account_id=$1", [accountId]);
}
function deliver(id: string) {
  return app.inject({ method: 'POST', url: '/api/v1/webhooks/payments/fake', remoteAddress: '185.71.76.1',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '185.71.76.1' }, payload: Buffer.from(payments.notificationFor(id, 'payment_succeeded')) });
}
beforeAll(async () => { pool = await migratedPool('n4-partner-cabinet-fixes'); jpeg = await makeJpegFixture(); });
beforeEach(async () => {
  await truncateAll(pool);
  payments = createFakePaymentProvider();
  app = buildServer({ pool, payments, logger, ownerTelegramUserIds: [990000], config: { ...testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }), telegramBotToken: '' },
    storage: { async ensureBucket() {}, async putOriginal() {}, async removeObject() {}, async exists() { return true; }, async presignedGetUrl() { return 'https://invalid.test/synthetic'; } } });
  await app.ready();
});
afterEach(async () => { await app.close(); });
afterAll(async () => { await pool.end(); });

describe('partner cabinet fixes acceptance', () => {
  it('AC1 AC2 own links active blocked empty and inactive actor remain private', async () => {
    const a = await actor(), b = await actor(); const own = await blogger(a.accountId); await blogger(b.accountId);
    const blocked = await seedPartnerCode(pool, own.partnerId, `B${++counter}`, { status: 'blocked', blockedReason: 'manual' });
    const response = await read(a.token, '?partner_id=foreign&code=%3Cscript%3E');
    expect(response.statusCode).toBe(200); expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json().data.referral_links).toEqual(expect.arrayContaining([
      { code: own.code, status: 'active', referral_url: `https://tarelka.test/r/${own.code}` },
      { code: blocked.code, status: 'blocked', referral_url: `https://tarelka.test/r/${blocked.code}` },
    ]));
    expect(response.json().data.referral_links).toHaveLength(2);
    const serialized = JSON.stringify(response.json());
    for (const forbidden of ['account_id', 'partner_id', 'email', 'contact', 'ip_prefix', 'payer']) expect(serialized).not.toContain(`"${forbidden}"`);
    const bearer = await app.inject({ url: '/api/v1/partner/earnings', headers: { authorization: `Bearer ${a.token}`, host: 'evil.test' } });
    expect(bearer.json().data.referral_links[0].referral_url).toMatch(/^https:\/\/tarelka\.test\/r\//);
    await pool.query('DELETE FROM partner_code WHERE partner_id=$1', [own.partnerId]);
    expect((await read(a.token)).json().data.referral_links).toEqual([]);
    const c = await actor(); expect((await read(c.token)).statusCode).toBe(403);
    expect((await app.inject({ url: '/api/v1/partner/earnings' })).statusCode).toBe(401);
    await pool.query(`UPDATE account SET status='erasing' WHERE id=$1`, [a.accountId]);
    expect((await read(a.token)).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/v1/partner/dashboard', cookies: { n4_session: a.token } })).statusCode).toBe(401);
  });

  it('AC10 application role can read insert but cannot rewrite a first-paid decision', async () => {
    const a = await actor(); await deliver((await pay(a.accountId)).p.id);
    const application = createPool({ databaseUrl: appDatabaseUrl(), applicationName: 'n4-partner-app-permissions' });
    try {
      const privileges = (await application.query(`SELECT has_table_privilege(current_user,'partner_first_paid_attribution','SELECT') s,
        has_table_privilege(current_user,'partner_first_paid_attribution','INSERT') i,
        has_table_privilege(current_user,'partner_first_paid_attribution','UPDATE') u,
        has_table_privilege(current_user,'partner_first_paid_attribution','DELETE') d`)).rows[0];
      expect(privileges).toEqual({ s: true, i: true, u: false, d: false });
      expect((await application.query('SELECT decision FROM partner_first_paid_attribution WHERE account_id=$1', [a.accountId])).rows[0]!.decision).toBe('none');
      await expect(application.query(`UPDATE partner_first_paid_attribution SET decision='legacy_unresolved' WHERE account_id=$1`, [a.accountId])).rejects.toMatchObject({ code: '42501' });
    } finally { await application.end(); }
  });

  it('AC2 inactive cookie matrix denies named owner and partner data mutations', async () => {
    const a = await actor(); await pool.query('UPDATE account SET telegram_user_id=990000 WHERE id=$1', [a.accountId]);
    const p = await blogger(a.accountId);
    await pool.query(`INSERT INTO commission_entry(partner_id,kind,amount_minor,available_at) VALUES($1,'accrual',10000,now()-interval '30 days')`, [p.partnerId]);
    await pool.query(`INSERT INTO notification(account_id,kind,amount_minor) VALUES($1,'commission_accrued',10000)`, [a.accountId]);
    const inject = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => app.inject({ method, url, cookies: { n4_session: a.token }, headers: { origin: 'https://tarelka.test' }, payload });
    const reads = ['/api/v1/admin/overview', '/api/v1/partner/payout-details', '/api/v1/partner/earnings/export',
      '/api/v1/admin/export/commissions', '/api/v1/admin/export/payout-register', '/api/v1/notifications'];
    for (const url of reads) expect((await inject('GET', url)).statusCode, url).toBe(200);
    expect((await inject('PUT', '/api/v1/partner/payout-details', { method: 'other', note: 'synthetic active' })).statusCode).toBe(200);
    expect((await inject('POST', '/api/v1/notifications/read')).json().data.marked).toBe(1);
    expect((await inject('POST', '/api/v1/admin/payouts', { partner_id: p.partnerId, amount_minor: 1000, payout_key: randomUUID() })).statusCode).toBe(201);
    await pool.query('UPDATE notification SET read_at=NULL WHERE account_id=$1', [a.accountId]);
    const ledger = (await pool.query('SELECT id,kind,amount_minor FROM commission_entry ORDER BY id')).rows;
    for (const status of ['erasing', 'erased']) {
      await pool.query('UPDATE account SET status=$2 WHERE id=$1', [a.accountId, status]);
      for (const url of reads) {
        const response = await inject('GET', url);
        expect(response.headers['cache-control'], url).toBe('no-store');
        if (url === '/api/v1/notifications') expect(response.json()).toEqual({ data: { unread: 0, items: [] } });
        else expect(response.statusCode, url).toBe(url.startsWith('/api/v1/admin/') ? 404 : 401);
      }
      expect((await inject('PUT', '/api/v1/partner/payout-details', { method: 'other', note: 'forbidden mutation' })).statusCode).toBe(401);
      expect((await inject('POST', '/api/v1/notifications/read')).statusCode).toBe(401);
      expect((await inject('POST', '/api/v1/admin/payouts', { partner_id: p.partnerId, amount_minor: 1000, payout_key: randomUUID() })).statusCode).toBe(404);
      expect((await pool.query('SELECT payout_note FROM partner WHERE id=$1', [p.partnerId])).rows[0]!.payout_note).toBe('synthetic active');
      expect((await pool.query('SELECT read_at FROM notification WHERE account_id=$1', [a.accountId])).rows.every((n) => n.read_at === null)).toBe(true);
      expect((await pool.query('SELECT id,kind,amount_minor FROM commission_entry ORDER BY id')).rows).toEqual(ledger);
    }
  });

  it('AC3 accepted deeplink emits one prospective visit under competing retries', async () => {
    const a = await actor(), p = await blogger();
    const calls = await Promise.all(Array.from({ length: 10 }, () => applyPartnerCode({ rawCode: p.code, source: 'deeplink',
      deviceSessionId: a.sessionId, ipPrefix: '203.0.113.0/24', requestId: 'test' }, { pool, logger })));
    expect(calls.filter((c) => c.outcome === 'applied')).toHaveLength(1);
    expect((await pool.query(`SELECT type::text,partner_code_id FROM growth_event WHERE type='referral_visit'`)).rows).toEqual([{ type: 'referral_visit', partner_code_id: p.id }]);
    const b = await actor(); await applyPartnerCode({ rawCode: p.code, source: 'explicit', deviceSessionId: b.sessionId,
      ipPrefix: '203.0.113.0/24', requestId: 'test' }, { pool, logger });
    const blocked = await seedPartnerCode(pool, p.partnerId, `X${++counter}`, { status: 'blocked', blockedReason: 'manual' });
    for (const rawCode of ['INVALIDCODE', blocked.code]) await applyPartnerCode({ rawCode, source: 'deeplink', deviceSessionId: b.sessionId,
      ipPrefix: '203.0.113.0/24', requestId: 'test' }, { pool, logger });
    expect((await pool.query(`SELECT count(*)::int n FROM growth_event WHERE type='referral_visit'`)).rows[0]!.n).toBe(1);
  });

  it('AC4 parallel actual enqueue emits one attributed install and retry does not duplicate', async () => {
    const a = await actor(), p = await blogger(); await attribute(a.sessionId, p.id, 'pending');
    const multipart = buildMultipartBody([{ fieldName: 'photo', filename: 'meal.jpg', contentType: 'image/jpeg', data: jpeg }]);
    const key = randomUUID();
    const responses = await Promise.all(Array.from({ length: 6 }, (_, i) => app.inject({ method: 'POST', url: '/api/v1/scans', cookies: { n4_session: a.token },
      headers: { 'content-type': multipart.contentType, 'idempotency-key': i < 2 ? key : randomUUID() }, payload: multipart.body })));
    expect(responses.map((r) => r.statusCode)).toEqual(Array(6).fill(202));
    expect((await pool.query(`SELECT partner_code_id FROM growth_event WHERE type='install'`)).rows).toEqual([{ partner_code_id: p.id }]);
    expect((await pool.query('SELECT count(*)::int n FROM session_install_event')).rows[0]!.n).toBe(1);
    const b = await actor(); await attribute(b.sessionId, p.id, 'rejected');
    await withTransaction(pool, (db) => recordFirstInstall(db, b.sessionId));
    expect((await pool.query(`SELECT partner_code_id FROM growth_event WHERE device_session_id=$1`, [b.sessionId])).rows[0]!.partner_code_id).toBeNull();
    const c = await actor();
    await expect(withTransaction(pool, async (db) => { await recordFirstInstall(db, c.sessionId); throw new Error('forced rollback'); })).rejects.toThrow('forced rollback');
    expect((await pool.query('SELECT * FROM session_install_event WHERE device_session_id=$1', [c.sessionId])).rowCount).toBe(0);
  });

  it('AC5 new visits preserve legacy counters rolling windows and denominator thresholds', async () => {
    const a = await actor(), p = await blogger(a.accountId);
    await pool.query(`INSERT INTO growth_event(type,device_session_id,partner_code_id) SELECT 'referral_visit',$1,$2 FROM generate_series(1,29)`, [a.sessionId, p.id]);
    let dashboard = await queryPartnerDashboard(pool, { accountId: a.accountId, window: 'day' });
    expect(dashboard.outcome === 'ok' && dashboard.data.link_conversion).toEqual({ insufficient_data: [29, 30] });
    await pool.query(`INSERT INTO growth_event(type,device_session_id,partner_code_id) VALUES('referral_visit',$1,$2),('install',$1,$2),('card_view',$1,$2),('activation',$1,$2),('share_click',$1,$2)`, [a.sessionId, p.id]);
    dashboard = await queryPartnerDashboard(pool, { accountId: a.accountId, window: 'week' });
    expect(dashboard.outcome === 'ok' && dashboard.data).toMatchObject({ referral_visits: 30, link_conversion: 1 / 30, transitions: 1, activations: 1, shares: 1, installs: 1 });
    const replacement = await blogger(); await attribute(a.sessionId, replacement.id, 'rejected');
    expect(await findAttributionForSession(pool, a.sessionId)).toBeNull();
    expect((await resolveOwnerGrowthContext(pool, a.accountId))?.partnerCodeId).toBeNull();
    await attribute(a.sessionId, replacement.id);
    expect((await pool.query(`SELECT DISTINCT partner_code_id FROM growth_event`)).rows).toEqual([{ partner_code_id: p.id }]);
    await pool.query(`UPDATE growth_event SET created_at=now()-interval '8 days'`);
    expect((await queryPartnerDashboard(pool, { accountId: a.accountId, window: 'week' }))).toMatchObject({ data: { no_data: true } });
    expect((await queryPartnerDashboard(pool, { accountId: a.accountId, window: 'all' }))).toMatchObject({ data: { referral_visits: 30 } });
  });

  it('AC6 full ledger oracle includes old debt and inclusive Moscow payout maturity', async () => {
    const a = await actor(), p = await blogger(a.accountId);
    const payoutDate = (await read(a.token)).json().data.next_payout_date;
    await pool.query(`INSERT INTO commission_entry(partner_id,kind,amount_minor,available_at,created_at)
      SELECT $1,'accrual',100,$2, '2026-01-01'::timestamptz+g*interval '1 microsecond' FROM generate_series(1,205) g`, [p.partnerId, payoutDate]);
    await pool.query(`INSERT INTO commission_entry(partner_id,kind,amount_minor,available_at,created_at,payout_key)
      VALUES($1,'payout',-30000,'2099-01-01','2020-01-01','old-payout'),($1,'clawback',-500,'2099-01-01','2020-01-02',NULL),
      ($1,'accrual',700,'2099-01-01','2020-01-03',NULL)`, [p.partnerId]);
    const result = await read(a.token, '?limit=1');
    expect(result.json().data).toMatchObject({ accrued_total_minor: 21200, clawed_back_total_minor: -500,
      paid_out_total_minor: 30000, balance_minor: -9300, due_next_payout_minor: -10000, deferred_to_following_minor: 700 });
    expect(result.json().data.entries).toHaveLength(1);
  });

  it('AC7 lossless keyset visits 205 equal-time ids once and hostile foreign cursors stay scoped', async () => {
    const a = await actor(), b = await actor(), p = await blogger(a.accountId); await blogger(b.accountId);
    await pool.query(`INSERT INTO commission_entry(partner_id,kind,amount_minor,available_at,created_at)
      SELECT $1,'accrual',100,now(), '2026-01-01T00:00:00.123456Z'::timestamptz FROM generate_series(1,205)`, [p.partnerId]);
    const seen: string[] = []; let cursor: string | null = null, firstCursor = '';
    do {
      const response = await read(a.token, `?limit=100${cursor ? `&cursor=${cursor}` : ''}`); expect(response.statusCode).toBe(200);
      const data = response.json().data; seen.push(...data.entries.map((e: { id: string }) => e.id)); cursor = data.next_cursor;
      if (!firstCursor && cursor) firstCursor = cursor;
      expect(data.balance_minor).toBe(20500); expect(data.entries.length).toBeLessThanOrEqual(100);
    } while (cursor);
    expect(seen).toHaveLength(205); expect(new Set(seen).size).toBe(205);
    expect(JSON.parse(Buffer.from(firstCursor, 'base64url').toString()).after.at).toBe('2026-01-01T00:00:00.123456Z');
    expect((await read(b.token, `?cursor=${firstCursor}`)).json().data.entries).toEqual([]);
    for (const query of ['limit=0', 'limit=101', 'limit=1.5', 'limit=1&limit=2', 'cursor=%3Cscript%3E', `cursor=${'a'.repeat(513)}`, 'cursor=e30', 'cursor=bnVsbA']) {
      expect((await read(a.token, `?${query}`)).statusCode, query).toBe(422);
    }
  });

  it('AC8 account partner survives late code new session and canceled expired refund return', async () => {
    const a = await actor(), p = await blogger(), other = await blogger(); await attribute(a.sessionId, p.id);
    const first = await pay(a.accountId); expect((await deliver(first.p.id)).statusCode).toBe(200);
    const anotherSession = randomUUID();
    await pool.query(`INSERT INTO device_session(id,account_id,cookie_token_hash,ip_prefix,anonymous_diary_expires_at) VALUES($1,$2,$3,'203.0.113.0/24',now()+interval '7 days')`, [anotherSession, a.accountId, randomUUID()]);
    await attribute(anotherSession, other.id);
    await pool.query('UPDATE device_session SET account_id=NULL WHERE id=$1', [a.sessionId]);
    for (const status of ['canceled', 'expired']) {
      await endPaidPeriod(a.accountId);
      await pool.query('UPDATE subscription SET status=$2 WHERE account_id=$1', [a.accountId, status]);
      const next = await pay(a.accountId); expect((await deliver(next.p.id)).statusCode).toBe(200);
    }
    payments.refund(first.p.id);
    await app.inject({ method: 'POST', url: '/api/v1/webhooks/payments/fake', remoteAddress: '185.71.76.1', headers: { 'content-type': 'application/json' }, payload: Buffer.from(payments.notificationFor(first.p.id, 'refund_succeeded')) });
    await endPaidPeriod(a.accountId);
    const fourth = await pay(a.accountId); await deliver(fourth.p.id);
    expect((await pool.query(`SELECT DISTINCT partner_id FROM commission_entry WHERE kind='accrual'`)).rows).toEqual([{ partner_id: p.partnerId }]);
    expect((await pool.query('SELECT partner_id,decision FROM partner_first_paid_attribution')).rows).toEqual([{ partner_id: p.partnerId, decision: 'fixed' }]);
  });

  it('AC9 first none and reviewed payment freeze decision without inventing accrual', async () => {
    const a = await actor(), p = await blogger(); const first = await pay(a.accountId); await deliver(first.p.id);
    await attribute(a.sessionId, p.id); await endPaidPeriod(a.accountId); const second = await pay(a.accountId); await deliver(second.p.id);
    expect((await pool.query('SELECT decision FROM partner_first_paid_attribution WHERE account_id=$1', [a.accountId])).rows[0]!.decision).toBe('none');
    expect((await pool.query('SELECT * FROM commission_entry')).rowCount).toBe(0);
    const b = await actor(); await attribute(b.sessionId, p.id);
    const blocked = await pay(b.accountId, 99999); expect((await deliver(blocked.p.id)).json().data.reason).toBe('needs_review');
    expect((await pool.query('SELECT account_id FROM partner_first_paid_attribution WHERE account_id=$1', [b.accountId])).rows).toEqual([]);
    const reviewed = await pay(b.accountId);
    payments.__state.payments.set(reviewed.p.id, { ...reviewed.p, feeMinor: null });
    expect((await deliver(reviewed.p.id)).statusCode).toBe(200);
    expect((await pool.query('SELECT needs_review,review_reason,net_minor,fulfillment_state FROM payment WHERE provider_payment_id=$1', [reviewed.p.id])).rows[0])
      .toEqual({ needs_review: true, review_reason: 'fee_missing', net_minor: null, fulfillment_state: 'granted' });
    expect((await pool.query('SELECT partner_id FROM partner_first_paid_attribution WHERE account_id=$1', [b.accountId])).rows[0]!.partner_id).toBe(p.partnerId);
    expect((await pool.query('SELECT * FROM commission_entry')).rowCount).toBe(0);
  });

  it('AC9 unknown fee and nonpositive net retain first partner without commission', async () => {
    for (const fee of [null, 100000]) {
      const a = await actor(), p = await blogger(); await attribute(a.sessionId, p.id);
      const first = await pay(a.accountId);
      payments.__state.payments.set(first.p.id, { ...first.p, feeMinor: fee });
      await deliver(first.p.id);
      expect((await pool.query('SELECT partner_id FROM partner_first_paid_attribution WHERE account_id=$1', [a.accountId])).rows[0]!.partner_id).toBe(p.partnerId);
    }
    expect((await pool.query('SELECT * FROM commission_entry')).rowCount).toBe(0);
  });

  it('AC10 self referral and legacy unresolved never create new automatic accruals', async () => {
    const a = await actor(), self = await blogger(a.accountId); await attribute(a.sessionId, self.id);
    await deliver((await pay(a.accountId)).p.id);
    expect((await pool.query('SELECT decision FROM partner_first_paid_attribution WHERE account_id=$1', [a.accountId])).rows[0]!.decision).toBe('none');
    const b = await actor(), other = await blogger(); await attribute(b.sessionId, other.id);
    await pool.query(`INSERT INTO partner_first_paid_attribution(account_id,decision,origin) VALUES($1,'legacy_unresolved','legacy_unresolved')`, [b.accountId]);
    await deliver((await pay(b.accountId)).p.id);
    expect((await pool.query('SELECT * FROM commission_entry')).rowCount).toBe(0);
    expect((await pool.query('SELECT decision FROM partner_first_paid_attribution WHERE account_id=$1', [b.accountId])).rows[0]!.decision).toBe('legacy_unresolved');
  });

  it('AC10 crossed partner payments do not deadlock notification account foreign keys', async () => {
    const a = await actor(), b = await actor(), pa = await blogger(a.accountId), pb = await blogger(b.accountId);
    await attribute(a.sessionId, pb.id); await attribute(b.sessionId, pa.id);
    const first = await pay(a.accountId), second = await pay(b.accountId);
    // Force both writers to hold their own account locks before the cross-account FK checks.
    await pool.query(`CREATE FUNCTION qa_cross_notification() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_sleep(0.2); RETURN NEW; END $$;
      CREATE TRIGGER qa_cross_notification BEFORE INSERT ON notification FOR EACH ROW EXECUTE FUNCTION qa_cross_notification()`);
    try {
      const responses = await Promise.all([deliver(first.p.id), deliver(second.p.id)]);
      expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
      expect((await pool.query('SELECT count(*)::int n FROM notification')).rows[0]!.n).toBe(2);
    } finally { await pool.query('DROP TRIGGER qa_cross_notification ON notification; DROP FUNCTION qa_cross_notification()'); }
  });

  it('AC10 verified late payment retains a financial tombstone without access for inactive account', async () => {
    const a = await actor(); const payment = await pay(a.accountId);
    await pool.query(`UPDATE account SET status='erasing' WHERE id=$1`, [a.accountId]);
    expect((await deliver(payment.p.id)).statusCode).toBe(200);
    expect((await pool.query('SELECT * FROM payment_event')).rowCount).toBe(1);
    expect((await pool.query('SELECT fulfillment_state,review_reason FROM payment')).rows).toEqual([{fulfillment_state:'blocked',review_reason:'account_inactive'}]);
    expect((await pool.query('SELECT * FROM subscription')).rowCount).toBe(0);
    expect((await pool.query('SELECT * FROM commission_entry')).rowCount).toBe(0);
  });

  it('AC10 payment progresses while auth erasure holds global scan budget lock', async () => {
    const a = await actor(), p = await blogger(); await attribute(a.sessionId, p.id);
    const payment = await pay(a.accountId);
    const blocker = await pool.connect();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await blocker.query('BEGIN'); await lockScanBudget(blocker);
      const response = await Promise.race([deliver(payment.p.id), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('money writer waited for global budget')), 3000);
      })]);
      expect(response.statusCode).toBe(200);
      expect((await pool.query('SELECT count(*)::int n FROM commission_entry')).rows[0]!.n).toBe(1);
    } finally { clearTimeout(timer); await blocker.query('ROLLBACK'); blocker.release(); }
  });

  it('AC10 concurrent verified payments dedup before extension and first decision rollback', async () => {
    const a = await actor(), p = await blogger(); await attribute(a.sessionId, p.id);
    const first = await pay(a.accountId);
    const responses = await Promise.all(Array.from({ length: 8 }, () => deliver(first.p.id)));
    expect(responses.every((r) => r.statusCode === 200)).toBe(true);
    const before = (await pool.query('SELECT current_period_end FROM subscription')).rows[0]!.current_period_end;
    // Different event ledger identity: an already stored provider payment must still not extend.
    await pool.query('DELETE FROM payment_event'); await deliver(first.p.id);
    expect((await pool.query('SELECT current_period_end FROM subscription')).rows[0]!.current_period_end).toEqual(before);
    // Manual renewals begin only after the funded period ends; different open
    // keys are intentionally not allowed to purchase concurrent extra periods.
    await endPaidPeriod(a.accountId);const two = await pay(a.accountId);await deliver(two.p.id);
    await endPaidPeriod(a.accountId);const three = await pay(a.accountId);await deliver(three.p.id);
    expect((await pool.query('SELECT * FROM partner_first_paid_attribution')).rowCount).toBe(1);
    expect((await pool.query('SELECT * FROM commission_entry')).rowCount).toBe(3);
    const b = await actor();
    await expect(withTransaction(pool, async (db) => {
      await db.query('SELECT id FROM account WHERE id=$1 FOR UPDATE', [b.accountId]);
      // Valid first_payment FK belongs to the same test payment; whole decision still rolls back.
      const paymentId = (await db.query<{ id: string }>('SELECT id FROM payment LIMIT 1')).rows[0]!.id;
      await firstPaidDecision(db, b.accountId, paymentId); throw new Error('rollback-decision');
    })).rejects.toThrow('rollback-decision');
    expect((await pool.query('SELECT * FROM partner_first_paid_attribution WHERE account_id=$1', [b.accountId])).rowCount).toBe(0);
    const beforeForgery = (await pool.query('SELECT count(*) FROM payment_event')).rows;
    const forged = await app.inject({ method: 'POST', url: '/api/v1/webhooks/payments/fake', remoteAddress: '185.71.76.1', headers: { 'content-type': 'application/json' }, payload: { event: 'payment.succeeded', object: { id: randomUUID() } } });
    expect(forged.statusCode).toBeGreaterThanOrEqual(400);
    expect((await pool.query('SELECT count(*) FROM payment_event')).rows).toEqual(beforeForgery);
  });
});
