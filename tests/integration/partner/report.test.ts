import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbPool } from '@n4/db';
import { createLogger } from '@n4/shared';
import { buildServer } from '../../../apps/api/src/server.js';
import { SESSION_COOKIE_NAME } from '../../../apps/api/src/session/create-device-session.js';
import { testApiConfig } from '../../helpers/config.js';
import { migratedPool, truncateAll } from '../../helpers/db.js';
import { seedAccount, seedDeviceSession, seedPartner, seedPartnerCode } from '../../helpers/partner.js';

let pool: DbPool;
let app: FastifyInstance;
const path = '/api/v1/partner/report';

beforeAll(async () => {
  pool = await migratedPool('n4-tests-partner-report');
  app = buildServer({ config: testApiConfig(), pool, logger: createLogger({ service: 'api-test', sink: () => {} }) });
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app.close();
  await pool.end();
});

beforeEach(async () => { await truncateAll(pool); });

async function signIn() {
  const accountId = await seedAccount(pool, '900100');
  const token = randomUUID();
  await pool.query(`INSERT INTO device_session (account_id,cookie_token_hash,ip_prefix,anonymous_diary_expires_at)
    VALUES ($1,$2,'203.0.113.0/24',now()+interval '7 days')`, [accountId, createHash('sha256').update(token).digest('hex')]);
  const headers = { cookie: `${SESSION_COOKIE_NAME}=${token}` };
  const get = (query = '') => app.inject({ method: 'GET', url: path + query, headers });
  return { accountId, token, headers, get };
}

async function setup() {
  const actor = await signIn();
  const { partnerId } = await seedPartner(pool, 'owner', actor.accountId);
  const a = await seedPartnerCode(pool, partnerId, 'MAIN');
  const b = await seedPartnerCode(pool, partnerId, 'OLDER', { status: 'blocked' });
  const foreign = await seedPartner(pool, 'other');
  const other = await seedPartnerCode(pool, foreign.partnerId, 'THEIRS');
  return { ...actor, partnerId, a, b, foreign, other };
}

async function payment(accountId: string, age: string, mode: 'live' | 'test' | 'fake' | null = 'live',
  state: 'granted' | 'blocked' = 'granted') {
  const id = randomUUID();
  await pool.query(`INSERT INTO payment
    (id,account_id,provider,provider_payment_id,environment,merchant_id,gross_minor,fee_minor,net_minor,status,paid_at,fulfillment_state)
    VALUES ($1,$2,$3,$4,$5,$6,50000,1000,49000,'succeeded',now()-$7::interval,$8)`,
  [id, accountId, mode === 'fake' ? 'fake' : 'yookassa', 'provider-' + id, mode,
    mode === 'fake' || mode === null ? null : '123456', age, state]);
  return id;
}

async function attribute(partnerId: string, accountId: string, paymentId: string, codeId: string | null) {
  await pool.query(`INSERT INTO partner_first_paid_attribution
    (account_id,partner_id,partner_code_id,first_payment_id,decision,origin) VALUES ($1,$2,$3,$4,'fixed','first_success')`,
  [accountId, partnerId, codeId, paymentId]);
}

async function accrue(partnerId: string, paymentId: string, age: string) {
  const id = randomUUID();
  await pool.query(`INSERT INTO commission_entry (id,partner_id,payment_id,kind,amount_minor,created_at,available_at)
    VALUES ($1,$2,$3,'accrual',24500,now()-$4::interval,now()+interval '14 days')`, [id, partnerId, paymentId, age]);
  return id;
}

describe('GET /api/v1/partner/report', () => {
  it('requires an authenticated partner and never reveals whether someone else owns a code', async () => {
    const anonymous = await app.inject({ method: 'GET', url: path });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.headers['cache-control']).toContain('no-store');
    const { get, accountId } = await signIn();
    expect((await get('?code=THEIRS')).statusCode).toBe(403);
    await seedPartner(pool, 'owner', accountId);
    const foreign = await seedPartner(pool, 'foreign');
    await seedPartnerCode(pool, foreign.partnerId, 'THEIRS');
    const forbidden = await get('?code=THEIRS');
    const missing = await get('?code=ABSENT');
    expect(forbidden.statusCode).toBe(404);
    expect(missing.statusCode).toBe(404);
    expect(forbidden.json()).toEqual(missing.json());
    expect(forbidden.headers['cache-control']).toContain('no-store');
    for (const q of ['window=month', 'window=day&window=all', 'code=', 'code=THEIRS&code=OTHER', 'partner_id=123']) {
      expect((await get('?' + q)).statusCode).toBe(422);
    }
  });

  it('uses the same actor as earnings and counts accounts separately from events, including historical codes', async () => {
    const { get, headers, token, a, b, other } = await setup();
    const buyer = await seedAccount(pool, '900101');
    const prior = await seedAccount(pool, '900102');
    const unrelated = await seedAccount(pool, '900103');
    await pool.query(`INSERT INTO partner_acquisition (account_id,partner_code_id,created_at) VALUES
      ($1,$2,now()), ($3,$4,now()-interval '2 days'), ($5,$6,now())`, [buyer, a.id, prior, b.id, unrelated, other.id]);
    const session = await seedDeviceSession(pool, 'visitor');
    await pool.query(`INSERT INTO growth_event (device_session_id,partner_code_id,type,created_at) VALUES
      ($1,$2,'referral_visit',now()), ($1,$2,'referral_visit',now()), ($1,$2,'activation',now()),
      ($1,$2,'share_click',now()), ($1,$2,'install',now()), ($1,$2,'card_view',now()),
      ($1,$3,'referral_visit',now()-interval '2 days'), ($1,$4,'referral_visit',now())`,
    [session.id, a.id, b.id, other.id]);

    const earnings = await app.inject({ method: 'GET', url: '/api/v1/partner/earnings', headers });
    expect(earnings.statusCode).toBe(200);
    const today = await app.inject({ method: 'GET', url: path, headers: { authorization: `Bearer ${token}` } });
    expect(today.statusCode).toBe(200);
    expect(today.headers['cache-control']).toBe('private, no-store');
    expect(today.json().data).toEqual({
      actor_key: earnings.json().data.actor_key, updated_at: expect.any(String), window: 'day', code: null,
      referral_visits: 2, transitions: 1, activations: 1, shares: 1, installs: 1, new_accounts: 1,
      paying_accounts: 0, renewed_accounts: 0, first_payments: 0, repeat_payments: 0, refunds: 0,
      accrued_minor: 0, clawed_back_minor: 0, unattributed_payments: 0,
    });
    expect((await get('?window=week')).json().data).toMatchObject({ referral_visits: 3, new_accounts: 2 });
    expect((await get('?window=week&code=OLDER')).json().data).toMatchObject({
      code: b.code, referral_visits: 1, transitions: 0, new_accounts: 1,
    });
    for (const value of [buyer, unrelated, session.id, a.id, b.id]) expect(today.body).not.toContain(value);
  });

  it('ranks granted live payments before the time filter, without guessing a code for historical purchases', async () => {
    const { get, partnerId, a, b, foreign, other } = await setup();
    const buyer = await seedAccount(pool, '900104');
    for (const mode of ['fake', 'test', null] as const) {
      await accrue(partnerId, await payment(buyer, '9 days', mode), '1 hour');
    }
    await payment(buyer, '2 hours', 'live', 'blocked');
    const first = await payment(buyer, '8 days');
    await attribute(partnerId, buyer, first, a.id);
    await accrue(partnerId, first, '8 days');
    await accrue(partnerId, await payment(buyer, '12 hours'), '12 hours');
    await accrue(partnerId, await payment(buyer, '1 hour'), '1 hour');

    const second = await seedAccount(pool, '900105');
    const fresh = await payment(second, '2 days');
    await attribute(partnerId, second, fresh, b.id);
    await accrue(partnerId, fresh, '2 days');
    const legacy = await seedAccount(pool, '900106');
    const unassigned = await payment(legacy, '3 hours');
    await attribute(partnerId, legacy, unassigned, null);
    await accrue(partnerId, unassigned, '3 hours');
    // Later acquisition data cannot prove the payment code.
    await pool.query('INSERT INTO partner_acquisition (account_id,partner_code_id) VALUES ($1,$2)', [legacy, a.id]);
    const stranger = await seedAccount(pool, '900107');
    const excluded = await payment(stranger, '1 hour');
    await attribute(foreign.partnerId, stranger, excluded, other.id);
    await accrue(foreign.partnerId, excluded, '1 hour');

    const day = await get('?window=day&code=MAIN');
    expect(day.statusCode).toBe(200);
    expect(day.json().data).toMatchObject({ paying_accounts: 1, renewed_accounts: 1, first_payments: 0,
      repeat_payments: 2, accrued_minor: 49000, unattributed_payments: 0 });
    const week = await get('?window=week');
    expect(week.json().data).toMatchObject({ paying_accounts: 3, renewed_accounts: 1, first_payments: 2,
      repeat_payments: 2, accrued_minor: 98000, unattributed_payments: 1 });
    const all = await get('?window=all');
    expect(all.json().data).toMatchObject({ paying_accounts: 3, renewed_accounts: 1, first_payments: 3,
      repeat_payments: 2, accrued_minor: 122500, unattributed_payments: 1 });
    for (const id of [first, fresh, unassigned, buyer, stranger, partnerId]) expect(all.body).not.toContain(id);
  });

  it('counts one refunded purchase and every clawback delta by posting date, even for an older payment', async () => {
    const { get, partnerId, a, accountId } = await setup();
    const buyer = await seedAccount(pool, '900108');
    const purchase = await payment(buyer, '10 days');
    await attribute(partnerId, buyer, purchase, a.id);
    const accrual = await accrue(partnerId, purchase, '10 days');
    await pool.query(`UPDATE payment SET refund_state='partial',refund_total_minor=10000,needs_review=true WHERE id=$1`, [purchase]);
    for (const [before, after] of [[0, 1000], [1000, 4900]] as const) {
      const resolution = randomUUID();
      await pool.query(`INSERT INTO refund_resolution
        (id,payment_id,refund_version,idempotency_key,canonical_request_hash,original_accrual_id,
         original_accrual_minor,previous_target_minor,target_clawback_minor,entitlement_action,actor_account_id,evidence_ref)
        VALUES ($1,$2,$3,$4,$3,$5,24500,$6,$7,'preserve',$8,'test')`,
      [resolution, purchase, createHash('sha256').update(resolution).digest('hex'), randomUUID(), accrual, before, after, accountId]);
      await pool.query(`INSERT INTO commission_entry (partner_id,payment_id,kind,amount_minor,resolution_id,available_at)
        VALUES ($1,$2,'clawback',$3,$4,now())`, [partnerId, purchase, before - after, resolution]);
    }
    expect((await get('?code=MAIN')).json().data).toMatchObject({
      paying_accounts: 0, first_payments: 0, refunds: 1, accrued_minor: 0, clawed_back_minor: 4900,
    });
    expect((await get('?code=OLDER')).json().data).toMatchObject({ refunds: 0, clawed_back_minor: 0 });
    expect((await get('?window=all')).json().data).toMatchObject({
      paying_accounts: 1, first_payments: 1, refunds: 1, accrued_minor: 24500, clawed_back_minor: 4900,
    });
  });
});
