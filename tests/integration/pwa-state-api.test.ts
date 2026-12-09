import { createECDH, createHash, randomBytes, randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { createPool, lockScanBudget, withTransaction, type DbPool } from '@n4/db';
import { cleanupPwaState, createPwaRepository, erasePwaForAccount, revokePwaForIdentity } from '../../packages/db/src/pwa/repository.js';
import type { PwaMutation, PwaRepository } from '../../packages/db/src/pwa/types.js';
import { registerPwaPrivacy, registerPwaRoutes } from '../../apps/api/src/pwa/routes.js';
import { sealPushSecret, openPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { createRateLimiter, registerRateLimit } from '../../apps/api/src/http/rate-limit.js';
import { syntheticPushConfig } from '../helpers/pwa-state.js';
import { migratedPool, truncateAll, requireDatabaseUrl, appDatabaseUrl } from '../helpers/db.js';
import type { PwaOptInInput, PwaPreferences } from '@n4/shared';

const config = syntheticPushConfig(), origin = 'https://tarelka.test';
const prefs: PwaPreferences = { timezone: 'Europe/Moscow', lunch: { enabled: true, time: '12:30' }, dinner: { enabled: false, time: '19:00' }, quiet: { start: '22:00', end: '09:00' }, paused_until: null, show_remaining: false };
function hash(value: string) { return createHash('sha256').update(value).digest('hex'); }
interface Owner { id: string; token: string; account: string | null }
let pool: DbPool, repository: PwaRepository;
const apps: FastifyInstance[] = [];
beforeAll(async () => { pool = await migratedPool('n4-pwa-state-api'); repository = createPwaRepository(pool, { sealSecret: (s, id, gen) => sealPushSecret(config, s, id, gen) }); });
beforeEach(async () => { await truncateAll(pool); });
afterAll(async () => { for (const app of apps) await app.close(); await pool?.end(); });
async function owner(withAccount = false): Promise<Owner> {
  const account = withAccount ? (await pool.query<{ id: string }>(`INSERT INTO account (email,password_hash) VALUES ($1,'unused') RETURNING id`, [`${randomUUID()}@fixture.test`])).rows[0]!.id : null;
  const token = randomBytes(32).toString('base64url');
  const row = (await pool.query<{ id: string }>(`INSERT INTO device_session (cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id) VALUES ($1,'203.0.113.0/24',clock_timestamp()+interval '7 days',$2) RETURNING id`, [hash(token), account])).rows[0]!;
  return { id: row.id, token, account };
}
function mutation(o: Owner, install?: string, key = randomUUID(), body: unknown = {}): PwaMutation {
  return { sessionHash: hash(o.token), ...(install ? { installHash: hash(install) } : {}), key, requestHash: hash(JSON.stringify(body)) };
}
function input(endpoint = `https://updates.push.services.mozilla.com/wpush/v1/${randomUUID()}`, expected_generation = 1): PwaOptInInput {
  const key = createECDH('prime256v1'); key.generateKeys();
  return { expected_generation, confirm_rebind: false, subscription: { endpoint, expirationTime: null, keys: { p256dh: key.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } }, preferences: prefs };
}
async function bound(o: Owner, body = input()) {
  const boot = await repository.bootstrap(mutation(o)), install = boot.issuedToken!;
  const proof = mutation(o, install, randomUUID(), body), current = await repository.optIn(proof, body);
  return { install, current, proof, body };
}
async function app(disabled = false, globalLimit = 1000) {
  const server = Fastify({ logger: false }); server.register(cookie);
  registerPwaPrivacy(server); registerRateLimit(server, createRateLimiter({ mutatePerMinute: globalLimit, readPerMinute: globalLimit }), () => '203.0.113.0/24');
  registerPwaRoutes(server, { repository, config: disabled ? { mode: 'disabled' } : config, appOrigin: origin, ipKeyOf: () => '203.0.113.0/24' });
  await server.ready(); apps.push(server); return server;
}
const headers = () => ({ origin, 'content-type': 'application/json', 'idempotency-key': randomUUID() });
function cookies(o: Owner, install?: string) { return { n4_session: o.token, ...(install ? { n4_pwa_install: install } : {}) }; }
async function queue(install: string, status = 'queued') {
  return (await pool.query<{ id: string }>(`WITH moment AS MATERIALIZED (SELECT clock_timestamp() AS at)
    INSERT INTO pwa_dispatch (installation_id,category,local_date,binding_generation,preference_version,scheduled_at,expires_at,not_before,status,leased_until)
    SELECT i.id,'lunch',current_date,generation,1,m.at,m.at+interval '15 minutes',m.at,$2,
      CASE WHEN $2='sending' THEN m.at-interval '1 second' ELSE NULL END FROM pwa_installation i CROSS JOIN moment m WHERE install_token_hash=$1 RETURNING id`, [hash(install), status])).rows[0]!.id;
}
describe('PWA state repository on real PostgreSQL', () => {
  it('creates only bounded unbound proof rows and cannot recover a lost first cookie from its UUID', async () => {
    const o = await owner(), key = randomUUID(), p = mutation(o, undefined, key);
    const first = await repository.bootstrap(p), lost = await repository.bootstrap(p);
    expect(first.data).toEqual({ generation: 1, state: 'unbound', preference_version: 0 }); expect(lost.issuedToken).not.toBe(first.issuedToken);
    expect((await repository.current(mutation(o, first.issuedToken))).preferences).toBeNull();
    await repository.bootstrap(p); await repository.bootstrap(p);
    await expect(repository.bootstrap(p)).rejects.toMatchObject({ status: 429, code: 'pwa_bootstrap_limit' });
    expect((await pool.query('SELECT id FROM pwa_preference')).rowCount).toBe(0); expect((await pool.query('SELECT id FROM free_trial_budget')).rowCount).toBe(0);
  });
  it('requires both cookie proofs for reads, retires foreign proof into a fresh unbound bootstrap and replays established bootstrap', async () => {
    const a = await owner(), b = await owner(), boundA = await bound(a);
    await expect(repository.current(mutation(b, boundA.install))).rejects.toMatchObject({ status: 404 });
    const recovered = await repository.bootstrap(mutation(b, boundA.install));
    expect(recovered).toMatchObject({ status: 201, data: { state: 'unbound', preference_version: 0 } });
    expect(recovered.issuedToken).not.toBe(boundA.install);
    expect((await repository.current(mutation(b, recovered.issuedToken))).preferences).toBeNull();
    expect((await repository.current(mutation(a, boundA.install))).subscription_active).toBe(false);
    const p = mutation(a, boundA.install), first = await repository.bootstrap(p), again = await repository.bootstrap(p);
    expect(first).toEqual(again); expect(first.issuedToken).toBeUndefined();
    await expect(repository.current(mutation(a))).rejects.toMatchObject({ status: 404 });
  });
  it('atomically stores encrypted active tuple and actual explicit preferences, with no quota creation or secret response', async () => {
    const a = await owner(true), b = await bound(a), stored = (await pool.query('SELECT * FROM pwa_installation')).rows[0]!;
    expect(b.current).toMatchObject({ state: 'active', generation: 1, preference_version: 1, subscription_active: true, preferences: prefs });
    expect(b.current.prompt_category).toBeNull(); expect(stored.account_id).toBe(a.account); expect(stored.subscription_expires_at).toBeNull();
    expect(JSON.stringify(b.current)).not.toMatch(/endpoint|p256dh|auth|secret|account_id|device_session_id/);
    expect(openPushSecret(config, { endpointDigest: stored.endpoint_digest, ciphertext: stored.secret_ciphertext, keyId: stored.secret_key_id, nonce: stored.secret_nonce, tag: stored.secret_tag, vapidKeyId: stored.vapid_key_id }, stored.id, 1)).toEqual(b.body.subscription);
    expect((await pool.query('SELECT id FROM free_trial_budget')).rowCount).toBe(0);
    expect((await pool.query('SELECT next_due_at FROM pwa_schedule WHERE enabled')).rows[0]!.next_due_at.getTime()).toBeGreaterThan(Date.now());
  });
  it('serializes simultaneous same-key opt-in into one generation/version and rejects changed body', async () => {
    const a = await owner(), boot = await repository.bootstrap(mutation(a)), body = input(), p = mutation(a, boot.issuedToken, randomUUID(), body);
    const [one, two] = await Promise.all([repository.optIn(p, body), repository.optIn(p, body)]);
    expect(one).toEqual(two); expect(one.preference_version).toBe(1);
    await expect(repository.optIn({ ...p, requestHash: hash('changed') }, { ...body, preferences: { ...prefs, show_remaining: true } })).rejects.toMatchObject({ status: 409, code: 'pwa_idempotency_conflict' });
    expect((await pool.query('SELECT id FROM pwa_mutation_receipt')).rowCount).toBe(1);
  });
  it('fences active endpoint replacement so a previous binding and its idempotency key cannot restore it', async () => {
    const a = await owner(), b = await bound(a), replacement = input(undefined, 1), updated = await repository.optIn(mutation(a, b.install, randomUUID(), replacement), replacement);
    expect(updated.generation).toBe(2); expect(updated.preference_version).toBe(2);
    await expect(repository.optIn(b.proof, b.body)).rejects.toMatchObject({ status: 409 });
    expect((await repository.current(mutation(a, b.install))).generation).toBe(2);
  });
  it('rejects duplicate endpoint without transfer and rolls back all losing preferences and receipts', async () => {
    const a = await owner(), b = await owner(), body = input(), first = await bound(a, body), second = await repository.bootstrap(mutation(b));
    await expect(repository.optIn(mutation(b, second.issuedToken, randomUUID(), body), body)).rejects.toMatchObject({ status: 409, code: 'pwa_subscription_conflict' });
    expect((await repository.current(mutation(b, second.issuedToken))).state).toBe('unbound');
    expect((await repository.current(mutation(a, first.install))).subscription_active).toBe(true);
    expect((await pool.query('SELECT id FROM pwa_preference')).rowCount).toBe(1);
  });
  it('deduplicates authority case and default443 aliases while retaining the opaque encrypted endpoint', async () => {
    const a = await owner(), b = await owner(), body = input('https://updates.push.services.mozilla.com/wpush/v1/opaque');
    await bound(a, body); const boot = await repository.bootstrap(mutation(b));
    const alias = { ...body, subscription: { ...body.subscription, endpoint: 'https://UPDATES.PUSH.SERVICES.MOZILLA.COM:443/wpush/v1/opaque' } };
    await expect(repository.optIn(mutation(b, boot.issuedToken, randomUUID(), alias), alias)).rejects.toMatchObject({ status: 409, code: 'pwa_subscription_conflict' });
  });
  it('serializes optimistic preferences with one winner, preserving category cooldown and local-day uniqueness', async () => {
    const a = await owner(), b = await bound(a); await pool.query(`UPDATE pwa_schedule SET last_admitted_at='2026-12-01T10:00Z' WHERE category='lunch'`);
    const make = (show: boolean) => ({ expected_generation: 1, expected_version: 1, preferences: { ...prefs, show_remaining: show } });
    const results = await Promise.allSettled([true, false].map(show => repository.preferences(mutation(a, b.install, randomUUID(), make(show)), make(show))));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1); expect(results.filter(r => r.status === 'rejected')).toHaveLength(1);
    expect((await repository.current(mutation(a, b.install))).preference_version).toBe(2);
    expect((await pool.query(`SELECT last_admitted_at FROM pwa_schedule WHERE category='lunch'`)).rows[0]!.last_admitted_at.toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });
  it('disable clears all material and queued work, permits matching replay and requires explicit rebind', async () => {
    const a = await owner(), b = await bound(a), id = await queue(b.install), p = mutation(a, b.install, randomUUID(), { expected_generation: 1 });
    const disabled = await repository.disable(p, 1); expect(disabled).toEqual({ enabled: false, generation: 2 });
    expect(await repository.disable(p, 1)).toEqual(disabled);
    const current = await repository.current(mutation(a, b.install)); expect(current).toMatchObject({ state: 'revoked', preferences: null, prompt_category: null, subscription_active: false });
    const stored = (await pool.query('SELECT * FROM pwa_installation')).rows[0]!;
    for (const field of ['endpoint_digest', 'secret_ciphertext', 'secret_nonce', 'secret_tag', 'secret_key_id', 'vapid_key_id', 'subscription_expires_at']) expect(stored[field]).toBeNull();
    expect((await pool.query('SELECT status,terminal_reason FROM pwa_dispatch WHERE id=$1', [id])).rows[0]).toEqual({ status: 'skipped', terminal_reason: 'revoked' });
    const rebind = input(undefined, 2);
    await expect(repository.optIn(mutation(a, b.install, randomUUID(), rebind), rebind)).rejects.toMatchObject({ code: 'pwa_rebind_required' });
    const approved = { ...rebind, confirm_rebind: true }; expect((await repository.optIn(mutation(a, b.install, randomUUID(), approved), approved)).generation).toBe(3);
  });
  it('identity revoke rolls back with identity change, then hides prior preferences and refuses stale generation', async () => {
    const a = await owner(true), b = await bound(a), current = () => repository.current(mutation(a, b.install));
    await expect(withTransaction(pool, async db => {
      await lockScanBudget(db); await db.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE', [a.account]); await db.query('SELECT id FROM device_session WHERE id=$1 FOR NO KEY UPDATE', [a.id]);
      await revokePwaForIdentity(db, { sessionIds: [a.id] }); await db.query('UPDATE device_session SET account_id=NULL WHERE id=$1', [a.id]); throw new Error('forced rollback');
    })).rejects.toThrow('forced rollback');
    expect((await current()).state).toBe('active');
    await withTransaction(pool, async db => {
      await lockScanBudget(db); await db.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE', [a.account]); await db.query('SELECT id FROM device_session WHERE id=$1 FOR NO KEY UPDATE', [a.id]);
      await revokePwaForIdentity(db, { sessionIds: [a.id] }); await db.query('UPDATE device_session SET account_id=NULL WHERE id=$1', [a.id]);
    });
    expect(await current()).toMatchObject({ state: 'revoked', generation: 2, preferences: null });
    await expect(repository.optIn(b.proof, b.body)).rejects.toMatchObject({ status: 409 });
  });
  it('rejects inactive actor even with both valid cookies and does not leak old preferences', async () => {
    const a = await owner(true), b = await bound(a); await pool.query(`UPDATE account SET status='erasing' WHERE id=$1`, [a.account]);
    await expect(repository.current(mutation(a, b.install))).rejects.toMatchObject({ status: 409, code: 'pwa_identity_conflict' });
  });
  it('enforces retained receipt cap and does not write preferences after refusal', async () => {
    const a = await owner(), b = await bound(a), i = (await pool.query('SELECT id FROM pwa_installation')).rows[0]!;
    await pool.query(`INSERT INTO pwa_mutation_receipt (installation_id,device_session_id,binding_generation,method,route,idempotency_key,request_hash,status_code,response_snapshot,expires_at)
      SELECT $1,$2,1,'POST','bootstrap',gen_random_uuid(),repeat('0',64),200,'{}',clock_timestamp()+interval '24 hours' FROM generate_series(1,99)`, [i.id, a.id]);
    const p = { expected_generation: 1, expected_version: 1, preferences: { ...prefs, show_remaining: true } };
    await expect(repository.preferences(mutation(a, b.install, randomUUID(), p), p)).rejects.toMatchObject({ status: 429 });
    expect((await repository.current(mutation(a, b.install))).preferences!.show_remaining).toBe(false);
  });
  it('cleans90day idle nullable expiry,24hour unbound,30day tombstone and receipt, without extending idle before revoke', async () => {
    const a = await owner(), b = await bound(a), unbound = await repository.bootstrap(mutation(await owner()));
    await pool.query(`UPDATE pwa_installation SET last_client_seen_at=clock_timestamp()-interval '91 days' WHERE install_token_hash=$1`, [hash(b.install)]);
    expect((await repository.current(mutation(a, b.install))).state).toBe('revoked');
    await pool.query(`UPDATE pwa_installation SET purge_after=clock_timestamp()-interval '1 second' WHERE install_token_hash IN ($1,$2)`, [hash(b.install), hash(unbound.issuedToken!)]);
    const outcome = await cleanupPwaState(pool); expect(outcome.purged).toBe(2);
    expect((await pool.query('SELECT id FROM pwa_installation')).rowCount).toBe(0);
  });
  it('expires browser subscription and marks stale sending unknown without a resend', async () => {
    const a = await owner(), b = await bound(a), id = await queue(b.install, 'sending');
    const outcome = await cleanupPwaState(pool); expect(outcome.dispatch).toBe(0);
    expect((await pool.query('SELECT status,terminal_reason FROM pwa_dispatch WHERE id=$1', [id])).rows[0]).toEqual({ status: 'delivery_unknown', terminal_reason: 'network_unknown' });
    await pool.query(`UPDATE pwa_installation SET subscription_expires_at=clock_timestamp()-interval '1 second'`);
    expect((await cleanupPwaState(pool)).revoked).toBe(1);
  });
  it('erases retained account snapshots and currently-bound anonymous rows immediately with cascading child removal', async () => {
    const a = await owner(true), b = await bound(a); await queue(b.install);
    const c = await owner(), anonymous = await bound(c); await pool.query('UPDATE device_session SET account_id=$1 WHERE id=$2', [a.account, c.id]);
    await withTransaction(pool, async db => {
      await lockScanBudget(db); await db.query('SELECT id FROM account WHERE id=$1 FOR NO KEY UPDATE', [a.account]); await db.query('SELECT id FROM device_session WHERE id=ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE', [[a.id, c.id]]);
      expect(await erasePwaForAccount(db, a.account!, 1)).toBe(1); expect(await erasePwaForAccount(db, a.account!, 100)).toBe(1); expect(await erasePwaForAccount(db, a.account!)).toBe(0);
    });
    expect(anonymous.install).toBeTruthy(); for (const table of ['pwa_installation','pwa_preference','pwa_schedule','pwa_dispatch','pwa_mutation_receipt']) expect((await pool.query(`SELECT id FROM ${table}`)).rowCount).toBe(0);
  });
  it('makes progress with a one-connection pool without borrowing recursively or changing budget usage', async () => {
    const small = createPool({ databaseUrl: requireDatabaseUrl(), applicationName: 'n4-pwa-small-pool', max: 1, connectionTimeoutMillis: 1000 });
    try { const r = createPwaRepository(small, { sealSecret: (s, id, gen) => sealPushSecret(config, s, id, gen) }), a = await owner(), boot = await r.bootstrap(mutation(a)), body = input();
      await r.optIn(mutation(a, boot.issuedToken, randomUUID(), body), body); expect((await r.current(mutation(a, boot.issuedToken))).state).toBe('active');
      expect((await pool.query('SELECT id FROM free_trial_budget')).rowCount).toBe(0);
    } finally { await small.end(); }
  });
  it('operates with the actual n4_app role grants rather than relying on migration-owner privileges', async () => {
    const appPool = createPool({ databaseUrl: appDatabaseUrl(), applicationName: 'n4-pwa-app-role', max: 1 });
    try { const r = createPwaRepository(appPool, { sealSecret: (s, id, gen) => sealPushSecret(config, s, id, gen) }), a = await owner(), boot = await r.bootstrap(mutation(a)), body = input();
      expect((await appPool.query('SELECT current_user AS role')).rows[0]!.role).toBe('n4_app');
      await r.optIn(mutation(a, boot.issuedToken, randomUUID(), body), body); expect((await r.current(mutation(a, boot.issuedToken))).subscription_active).toBe(true);
      expect(await r.disable(mutation(a, boot.issuedToken, randomUUID(), { expected_generation: 1 }), 1)).toEqual({ enabled: false, generation: 2 });
    } finally { await appPool.end(); }
  });
  it('rechecks account state after waiting at the real budget gate and rolls back a previously valid pending mutation', async () => {
    const a = await owner(true), b = await bound(a), gate = await pool.connect();
    try {
      await gate.query('BEGIN'); await lockScanBudget(gate);
      const body = { expected_generation: 1, expected_version: 1, preferences: { ...prefs, show_remaining: true } };
      const waiting = repository.preferences(mutation(a, b.install, randomUUID(), body), body);
      // Observe an actual blocked advisory acquisition, not an arbitrary ordering delay.
      let blocked = false;
      for (let n = 0; n < 100; n++) {
        const q = await gate.query<{ count: string }>(`SELECT count(*) FROM pg_stat_activity WHERE application_name='n4-pwa-state-api' AND wait_event='advisory'`);
        if (Number(q.rows[0]!.count) > 0) { blocked = true; break; }
        await gate.query('SELECT pg_sleep(0.005)');
      }
      expect(blocked).toBe(true);
      await gate.query(`UPDATE account SET status='erasing' WHERE id=$1`, [a.account]); await gate.query('COMMIT');
      await expect(waiting).rejects.toMatchObject({ status: 409, code: 'pwa_identity_conflict' });
      expect((await pool.query('SELECT show_remaining FROM pwa_preference')).rows[0]!.show_remaining).toBe(false);
    } finally { await gate.query('ROLLBACK'); gate.release(); }
  });
  it('uses post-lock database clock for expiry rather than a stale transaction-start timestamp', async () => {
    const a = await owner(), boot = await repository.bootstrap(mutation(a)), gate = await pool.connect();
    try {
      await gate.query('BEGIN'); await lockScanBudget(gate);
      const body = input();
      const expiring = { ...body, subscription: { ...body.subscription, expirationTime: Date.now() + 150 } };
      const waiting = repository.optIn(mutation(a, boot.issuedToken, randomUUID(), expiring), expiring);
      let blocked = false;
      for (let n = 0; n < 100; n++) { const q = await gate.query<{ count: string }>(`SELECT count(*) FROM pg_stat_activity WHERE application_name='n4-pwa-state-api' AND wait_event='advisory'`); if (Number(q.rows[0]!.count) > 0) { blocked = true; break; } await gate.query('SELECT pg_sleep(0.005)'); }
      expect(blocked).toBe(true); await gate.query('SELECT pg_sleep(0.2)'); await gate.query('COMMIT');
      await expect(waiting).rejects.toMatchObject({ status: 422 });
      expect((await repository.current(mutation(a, boot.issuedToken))).state).toBe('unbound');
    } finally { await gate.query('ROLLBACK'); gate.release(); }
  });
  it('caps cleanup and removes expired receipts plus30day terminal dispatches while preserving an active browser tuple', async () => {
    const a = await owner(), b = await bound(a), id = await queue(b.install);
    await pool.query(`UPDATE pwa_mutation_receipt SET expires_at=clock_timestamp()-interval '1 second'`);
    await pool.query(`UPDATE pwa_dispatch SET status='accepted',completed_at=clock_timestamp()-interval '31 days' WHERE id=$1`, [id]);
    const outcome = await cleanupPwaState(pool, 1); expect(outcome).toEqual({ revoked: 0, purged: 0, receipts: 1, dispatch: 1 });
    expect((await repository.current(mutation(a, b.install))).subscription_active).toBe(true);
    await expect(cleanupPwaState(pool, 101)).rejects.toThrow('pwa_invalid_batch');
  });
  it('retains a sending handoff at revoke but blocks every queued or leased job and cannot recreate old material', async () => {
    const a = await owner(), b = await bound(a), id = await queue(b.install, 'sending');
    await repository.disable(mutation(a, b.install, randomUUID(), { expected_generation: 1 }), 1);
    expect((await pool.query('SELECT status FROM pwa_dispatch WHERE id=$1', [id])).rows[0]!.status).toBe('sending');
    expect((await repository.current(mutation(a, b.install))).subscription_active).toBe(false);
    expect((await pool.query('SELECT secret_ciphertext FROM pwa_installation')).rows[0]!.secret_ciphertext).toBeNull();
  });
  it('allows both categories off without deleting the browser tuple or implicitly creating a new subscription', async () => {
    const a = await owner(), b = await bound(a), before = (await pool.query('SELECT endpoint_digest FROM pwa_installation')).rows[0]!.endpoint_digest;
    const body = { expected_generation: 1, expected_version: 1, preferences: { ...prefs, lunch: { enabled: false, time: '12:30' }, dinner: { enabled: false, time: '19:00' } } };
    const updated = await repository.preferences(mutation(a, b.install, randomUUID(), body), body);
    expect(updated.preferences!.lunch.enabled).toBe(false); expect(updated.subscription_active).toBe(true);
    expect((await pool.query('SELECT enabled,next_due_at FROM pwa_schedule')).rows).toEqual([{ enabled: false, next_due_at: null }, { enabled: false, next_due_at: null }]);
    expect((await pool.query('SELECT endpoint_digest FROM pwa_installation')).rows[0]!.endpoint_digest).toBe(before);
  });
});

describe('PWA HTTP boundary on real PostgreSQL', () => {
  it('offers disabled capability without actor or writes, rejects native persistence and sends secure install-cookie', async () => {
    const s = await app(true), capabilities = await s.inject('/api/v1/pwa/capabilities');
    expect(capabilities.json().data).toEqual({ available: false, reason: 'disabled' }); expect(capabilities.headers['cache-control']).toBe('private, no-store'); expect(capabilities.headers['referrer-policy']).toBe('no-referrer');
    expect((await pool.query('SELECT id FROM pwa_installation')).rowCount).toBe(0);
    const a = await owner(), boot = await s.inject({ method: 'POST', url: '/api/v1/pwa/installations/current', headers: headers(), cookies: cookies(a), payload: {} });
    expect(boot.statusCode).toBe(201); expect(boot.headers['set-cookie']).toMatch(/n4_pwa_install=.*HttpOnly; Secure; SameSite=Lax/);
    const install = boot.cookies[0]!.value;
    expect((await s.inject({ method: 'PUT', url: '/api/v1/pwa/current/opt-in', cookies: cookies(a, install), headers: headers(), payload: input() })).statusCode).toBe(503);
    expect((await pool.query(`SELECT id FROM pwa_installation WHERE state='active'`)).rowCount).toBe(0);
  });
  it('refuses cross-site origin before parsing even invalid JSON and never accepts Bearer ownership', async () => {
    const s = await app(), a = await owner();
    for (const h of [{ ...headers(), origin: 'https://evil.test' }, { ...headers(), 'sec-fetch-site': 'cross-site' }, { 'content-type': 'application/json', 'idempotency-key': randomUUID() }]) {
      const response = await s.inject({ method: 'POST', url: '/api/v1/pwa/installations/current', headers: h, cookies: cookies(a), payload: '{not-json' }); expect(response.statusCode).toBe(403); expect(response.body).not.toContain('not-json');
    }
    expect((await s.inject({ url: '/api/v1/pwa/current', headers: { authorization: 'Bearer guessed' }, cookies: cookies(a) })).statusCode).toBe(401);
    expect((await pool.query('SELECT id FROM pwa_installation')).rowCount).toBe(0);
  });
  it('enforces PWA5/min and20/min before invalid body parsing, with private general-limiter429', async () => {
    const s = await app(), a = await owner(), boot = await repository.bootstrap(mutation(a));
    for (let n = 0; n < 5; n++) expect((await s.inject({ method: 'PUT', url: '/api/v1/pwa/current/preferences', headers: headers(), cookies: cookies(a, boot.issuedToken), payload: '{broken' })).statusCode).toBe(422);
    const limited = await s.inject({ method: 'PUT', url: '/api/v1/pwa/current/preferences', headers: headers(), cookies: cookies(a, boot.issuedToken), payload: '{broken' }); expect(limited.statusCode).toBe(429);
    const ip = await app(); for (let n = 0; n < 20; n++) expect((await ip.inject({ method: 'POST', url: '/api/v1/pwa/installations/current', headers: headers(), payload: '{broken' })).statusCode).toBe(422);
    expect((await ip.inject({ method: 'POST', url: '/api/v1/pwa/installations/current', headers: headers(), payload: '{broken' })).statusCode).toBe(429);
    const general = await app(false, 1); await general.inject('/api/v1/pwa/current'); const denied = await general.inject('/api/v1/pwa/current'); expect(denied.statusCode).toBe(429); expect(denied.headers['cache-control']).toBe('private, no-store'); expect(denied.headers['referrer-policy']).toBe('no-referrer');
  });
  it('rejects extra fields invalid key oversized and query inputs without mutation or raw error exposure', async () => {
    const s = await app(), a = await owner();
    for (const params of [{ payload: { account_id: randomUUID() } }, { payload: {}, headers: { ...headers(), 'idempotency-key': 'guessed' } }, { payload: { padding: 'x'.repeat(9000) } }]) {
      const response = await s.inject({ method: 'POST', url: '/api/v1/pwa/installations/current', headers: headers(), cookies: cookies(a), ...params }); expect(response.statusCode).toBe(422);
    }
    expect((await s.inject('/api/v1/pwa/capabilities?token=hidden')).statusCode).toBe(422);
    expect((await pool.query('SELECT id FROM pwa_installation')).rowCount).toBe(0);
  });
  it('commits normal explicit HTTP opt-in and returns no endpoints keys or identity', async () => {
    const s = await app(), a = await owner(), boot = await repository.bootstrap(mutation(a)), body = input();
    const response = await s.inject({ method: 'PUT', url: '/api/v1/pwa/current/opt-in', headers: headers(), cookies: cookies(a, boot.issuedToken), payload: body });
    expect(response.statusCode).toBe(200); expect(response.json().data.preferences.show_remaining).toBe(false); expect(response.body).not.toMatch(/endpoint|p256dh|account_id|secret/);
    const current = await s.inject({ url: '/api/v1/pwa/current', cookies: cookies(a, boot.issuedToken) }); expect(current.json().data).toEqual(response.json().data);
  });
});
