import { createECDH, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { createPwaDispatchRepository, createPwaRepository, type DbPool } from '@n4/db';
import { createLogger, type PwaOptInInput, type PwaPreferences } from '@n4/shared';
import { buildServer } from '../../apps/api/src/server.js';
import { sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { hashPassword } from '../../apps/api/src/auth/password.js';
import { computeConsentTextHash } from '../../apps/api/src/consent/known-versions.js';
import { prepareReminderUi } from '../../apps/web/app/pwa/reminder-request.js';
import type { VerificationMessage } from '../../apps/api/src/email/mailer.js';
import { syntheticPushConfig } from '../helpers/pwa-state.js';
import { migratedPool, truncateAll } from '../helpers/db.js';
import { testApiConfig } from '../helpers/config.js';
import { TEST_MAIL_CONFIG } from '../helpers/email-registration.js';
import { buildInitData } from '../helpers/telegram.js';

const config = syntheticPushConfig(), appConfig = { ...testApiConfig({ rateLimits: { mutatePerMinute: 1000, readPerMinute: 1000 } }), mail: TEST_MAIL_CONFIG };
const origin = appConfig.appOrigin, password = 'identity-fix-password';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const preferences: PwaPreferences = { timezone: 'UTC', lunch: { enabled: true, time: '12:30' }, dinner: { enabled: true, time: '19:00' }, quiet: { start: '00:00', end: '00:00' }, paused_until: null, show_remaining: true };
let pool: DbPool, app: FastifyInstance, passwordHash: string;
const captures: VerificationMessage[] = [];
beforeAll(async () => { pool = await migratedPool('n4-pwa-identity-fix'); passwordHash = await hashPassword(password);
  app = buildServer({ pool, config: appConfig, pushConfig: config, logger: createLogger({ service: 'pwa-fix-test', sink: () => undefined }), mailCapture: async message => { captures.push(message); } }); await app.ready(); });
beforeEach(async () => { await truncateAll(pool); captures.length = 0; });
afterAll(async () => { await app?.close(); await pool?.end(); });
interface Actor { token: string; session: string; account: string | null; email: string }
async function actor(account: string | null | undefined = undefined): Promise<Actor> {
  const email = `${randomUUID()}@fixture.test`;
  if (account === undefined) account = (await pool.query<{ id: string }>('INSERT INTO account(email,password_hash,email_verified_at) VALUES($1,$2,clock_timestamp()) RETURNING id', [email, passwordHash])).rows[0]!.id;
  const token = randomBytes(32).toString('base64url'), budget = (await pool.query<{ id: string }>('INSERT INTO free_trial_budget(used) VALUES(7) RETURNING id')).rows[0]!.id;
  const session = (await pool.query<{ id: string }>(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id,free_trial_budget_id)
    VALUES($1,'198.18.6.0/24',clock_timestamp()+interval '7 days',$2,$3) RETURNING id`, [hash(token), account, budget])).rows[0]!.id;
  if (account) { const current = (await pool.query<{ free_trial_budget_id: string | null }>('SELECT free_trial_budget_id FROM account WHERE id=$1', [account])).rows[0]!;
    if (current.free_trial_budget_id) await pool.query('UPDATE device_session SET free_trial_budget_id=$2 WHERE id=$1', [session, current.free_trial_budget_id]);
    else await pool.query('UPDATE account SET free_trial_budget_id=$2 WHERE id=$1', [account, budget]); }
  return { token, session, account, email };
}
function proof(token: string, install?: string, body: unknown = {}) { return { sessionHash: hash(token), ...(install ? { installHash: hash(install) } : {}), key: randomUUID(), requestHash: hash(JSON.stringify(body)) }; }
const repository = () => createPwaRepository(pool, { sealSecret: (s, id, gen) => sealPushSecret(config, s, id, gen) });
function optIn(): PwaOptInInput { const key = createECDH('prime256v1'); key.generateKeys(); return { expected_generation: 1, confirm_rebind: false, preferences,
  subscription: { endpoint: `https://updates.push.services.mozilla.com/wpush/v1/${randomUUID()}`, expirationTime: null, keys: { p256dh: key.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } } }; }
async function bind(a: Actor) { const boot = await repository().bootstrap(proof(a.token)), input = optIn(); await repository().optIn(proof(a.token, boot.issuedToken!, input), input);
  const row = (await pool.query<{ id: string }>('SELECT id FROM pwa_installation WHERE install_token_hash=$1', [hash(boot.issuedToken!)])).rows[0]!; return { cookie: boot.issuedToken!, id: row.id }; }
async function stored(id: string) { return (await pool.query('SELECT state,generation,account_id,secret_ciphertext,endpoint_digest FROM pwa_installation WHERE id=$1', [id])).rows[0]; }
function cookie(a?: Actor, install?: string) { return { ...(a ? { n4_session: a.token } : {}), ...(install ? { n4_pwa_install: install } : {}) }; }
function cleared(response: LightMyRequestResponse) { return response.cookies.some(c => c.name === 'n4_pwa_install' && c.value === '' && c.maxAge === 0); }
async function admissions() { await pool.query(`UPDATE pwa_schedule SET next_due_at=clock_timestamp()-interval '1 second' WHERE enabled`); const d = createPwaDispatchRepository(pool); await d.enqueueDue(true); const claims = await d.claim(true, randomUUID()); return (await Promise.all(claims.map(c => d.admit(c, true, config.vapidKeyId)))).filter(Boolean); }
const post = (url: string, cookies: Record<string, string>, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, cookies, headers: { origin }, payload });
function capturedToken() { return new URLSearchParams(new URL(captures.at(-1)!.url).hash.slice(1)).get('token')!; }
function widget(nonce: string, id = 997001) { const user = { id, first_name: 'Fixture', auth_date: Math.floor(Date.now() / 1000) };
  const check = Object.entries(user).sort(([a],[b]) => a.localeCompare(b)).map(([key,value]) => `${key}=${value}`).join('\n');
  return { nonce, widget_user: { ...user, hash: createHmac('sha256', createHash('sha256').update(appConfig.telegramBotToken).digest()).update(check).digest('hex') } }; }

describe('Installation identity privacy and one browser frequency', () => {
  it('serializes competing same-session opt-ins and the database independently rejects two active rows', async () => {
    const a = await actor(), one = await repository().bootstrap(proof(a.token)), two = await repository().bootstrap(proof(a.token)), input1 = optIn(), input2 = optIn();
    await Promise.all([repository().optIn(proof(a.token, one.issuedToken!, input1), input1), repository().optIn(proof(a.token, two.issuedToken!, input2), input2)]);
    const rows = (await pool.query('SELECT * FROM pwa_installation ORDER BY created_at')).rows;
    expect(rows.filter(row => row.state === 'active')).toHaveLength(1); expect(rows.filter(row => row.state === 'revoked')).toHaveLength(1);
    const active = rows.find(row => row.state === 'active')!;
    await expect(pool.query(`INSERT INTO pwa_installation(device_session_id,account_id,install_token_hash,state,endpoint_digest,secret_ciphertext,secret_key_id,secret_nonce,secret_tag,vapid_key_id)
      VALUES($1,$2,$3,'active',$4,$5,$6,$7,$8,$9)`, [a.session, a.account, hash(randomUUID()), hash(randomUUID()), active.secret_ciphertext, active.secret_key_id, active.secret_nonce, active.secret_tag, active.vapid_key_id])).rejects.toMatchObject({ code: '23505', constraint: 'pwa_one_active_per_session' });
    expect((await admissions()).length).toBe(2);
  });
  it('preserves already admitted facts and forbids a replacement-cookie daily/cooldown bypass', async () => {
    const a = await actor(), old = await bind(a); expect((await admissions()).length).toBe(2);
    const before = (await pool.query('SELECT id,admitted_at,attempts FROM pwa_dispatch WHERE installation_id=$1 ORDER BY id', [old.id])).rows;
    const replacement = await bind(a); expect((await stored(old.id)).state).toBe('revoked'); expect((await stored(replacement.id)).state).toBe('active');
    expect((await admissions()).length).toBe(0);
    expect((await pool.query('SELECT id,admitted_at,attempts FROM pwa_dispatch WHERE installation_id=$1 ORDER BY id', [old.id])).rows).toEqual(before);
  });
  it('replacement fences already leased old work before either old or new queued work can be freshly admitted', async () => {
    const a = await actor(), old = await bind(a), dispatch = createPwaDispatchRepository(pool);
    await pool.query(`UPDATE pwa_schedule SET next_due_at=clock_timestamp()-interval '1 second' WHERE enabled`);
    await dispatch.enqueueDue(true); const oldClaims = await dispatch.claim(true, randomUUID()); expect(oldClaims).toHaveLength(2);
    await bind(a);
    expect(await Promise.all(oldClaims.map(claim => dispatch.admit(claim, true, config.vapidKeyId)))).toEqual([null, null]);
    expect((await admissions()).length).toBe(0);
    expect((await pool.query('SELECT status,terminal_reason,admitted_at FROM pwa_dispatch WHERE installation_id=$1', [old.id])).rows).toEqual([
      { status: 'skipped', terminal_reason: 'revoked', admitted_at: null }, { status: 'skipped', terminal_reason: 'revoked', admitted_at: null },
    ]);
  });
  it('keeps category cooldown across replacement and a different local date even with only one prior daily admission', async () => {
    const a = await actor(), old = await bind(a); await pool.query(`UPDATE pwa_schedule SET enabled=false WHERE category='dinner'`); expect((await admissions()).length).toBe(1);
    await pool.query(`UPDATE pwa_dispatch SET local_date=local_date-1 WHERE installation_id=$1`, [old.id]);
    await bind(a); await pool.query(`UPDATE pwa_schedule SET enabled=false WHERE category='dinner'`); expect((await admissions()).length).toBe(0);
  });
  it('keeps independent browser sessions independent even when both belong to the same account', async () => {
    const a = await actor(), b = await actor(a.account); await bind(a); await bind(b);
    expect((await pool.query(`SELECT id FROM pwa_installation WHERE state='active'`)).rowCount).toBe(2); expect((await admissions()).length).toBe(4);
  });
  it('device recreation retires only the exact old opaque proof, expires it after the session cookie and never transfers identity or quota', async () => {
    const a = await actor(), old = await bind(a), before = (await pool.query('SELECT used FROM free_trial_budget ORDER BY id')).rows;
    const response = await post('/api/v1/auth/device', cookie(undefined, old.cookie)); expect(response.statusCode).toBe(201);
    expect(response.cookies[0]!.name).toBe('n4_session'); expect(cleared(response)).toBe(true); expect(await stored(old.id)).toMatchObject({ state: 'revoked', secret_ciphertext: null });
    const freshToken = response.cookies[0]!.value;
    expect((await pool.query('SELECT account_id,free_trial_budget_id FROM device_session WHERE cookie_token_hash=$1', [hash(freshToken)])).rows[0]).toEqual({ account_id: null, free_trial_budget_id: null });
    expect((await pool.query('SELECT used FROM free_trial_budget ORDER BY id')).rows).toEqual(before); expect((await admissions()).length).toBe(0);
  });
  it('a stale revoked A proof cannot revoke a current B sibling on the old session', async () => {
    const a = await actor(), oldA = await bind(a), b = await actor();
    expect((await post('/api/v1/auth/login', cookie(a, oldA.cookie), { email: b.email, password })).statusCode).toBe(200);
    const currentB = await bind(a), before = await stored(currentB.id);
    const replacement = await post('/api/v1/auth/device', cookie(undefined, oldA.cookie)); expect(replacement.statusCode).toBe(201); expect(cleared(replacement)).toBe(true);
    expect(await stored(currentB.id)).toEqual(before); expect((await stored(oldA.id)).state).toBe('revoked');
  });
  it('reusing another valid session retires a mismatched installation without changing that session account or budget', async () => {
    const a = await actor(), old = await bind(a), b = await actor(), before = (await pool.query('SELECT account_id,free_trial_budget_id FROM device_session WHERE id=$1', [b.session])).rows[0];
    const response = await post('/api/v1/auth/device', cookie(b, old.cookie)); expect(response.statusCode).toBe(200); expect(cleared(response)).toBe(true);
    expect((await pool.query('SELECT account_id,free_trial_budget_id FROM device_session WHERE id=$1', [b.session])).rows[0]).toEqual(before); expect((await stored(old.id)).state).toBe('revoked');
  });
  it('direct valid email login with an expired session stops fresh A admission before publishing B', async () => {
    const a = await actor(), old = await bind(a), b = await actor();
    const response = await post('/api/v1/auth/login', cookie(undefined, old.cookie), { email: b.email, password }); expect(response.statusCode).toBe(200);
    expect(response.cookies[0]!.name).toBe('n4_session'); expect(cleared(response)).toBe(true); expect((await stored(old.id)).state).toBe('revoked');
    expect((await pool.query('SELECT account_id FROM device_session WHERE cookie_token_hash=$1', [hash(response.cookies[0]!.value)])).rows[0]!.account_id).toBe(b.account);
    expect((await admissions()).length).toBe(0); expect((await pool.query('SELECT used FROM free_trial_budget WHERE id=(SELECT free_trial_budget_id FROM account WHERE id=$1)', [b.account])).rows[0]!.used).toBe(7);
  });
  it('wrong password and malformed cookie/body identities cannot revoke or create a login session', async () => {
    const a = await actor(), old = await bind(a), b = await actor(), before = await stored(old.id), sessions = (await pool.query('SELECT id FROM device_session')).rowCount;
    const refused = await post('/api/v1/auth/login', cookie(undefined, old.cookie), { email: b.email, password: 'wrong-password' }); expect(refused.statusCode).toBe(401); expect(refused.cookies).toEqual([]);
    expect(await stored(old.id)).toEqual(before); expect((await pool.query('SELECT id FROM device_session')).rowCount).toBe(sessions);
    await post('/api/v1/auth/device', { n4_pwa_install: 'malformed' }, { installation_id: old.id, account_id: a.account }); expect(await stored(old.id)).toEqual(before);
    const unknown = await post('/api/v1/auth/device', { n4_pwa_install: randomBytes(32).toString('base64url') }); expect(cleared(unknown)).toBe(true); expect(await stored(old.id)).toEqual(before);
  });
  it('Mini App valid proof repairs the old binding, while wrong signature and replay leave current choices untouched', async () => {
    const a = await actor(), old = await bind(a), data = buildInitData('997002');
    const rejected = await post('/api/v1/auth/telegram', cookie(undefined, old.cookie), { init_data: 'not-signed' }); expect(rejected.statusCode).toBe(401); expect((await stored(old.id)).state).toBe('active');
    const success = await post('/api/v1/auth/telegram', cookie(undefined, old.cookie), { init_data: data }); expect(success.statusCode).toBe(200); expect(cleared(success)).toBe(true); expect(success.cookies[0]!.name).toBe('n4_session');
    const token = success.cookies[0]!.value, session = (await pool.query<{ id: string }>('SELECT id FROM device_session WHERE cookie_token_hash=$1', [hash(token)])).rows[0]!.id;
    const next = await bind({ ...a, token, session }), before = await stored(next.id);
    const replay = await post('/api/v1/auth/telegram', cookie(undefined, next.cookie), { init_data: data }); expect(replay.statusCode).toBe(401); expect(replay.cookies).toEqual([]); expect(await stored(next.id)).toEqual(before);
  });
  it('same-origin browser challenge repairs a missing session but an invalid-origin challenge does not', async () => {
    const a = await actor(), old = await bind(a), before = await stored(old.id);
    const invalid = await app.inject({ method: 'POST', url: '/api/v1/auth/telegram/browser/challenge', headers: { origin: 'https://other.test' }, cookies: cookie(undefined, old.cookie) }); expect(invalid.statusCode).toBe(403); expect(await stored(old.id)).toEqual(before);
    const valid = await post('/api/v1/auth/telegram/browser/challenge', cookie(undefined, old.cookie)); expect(valid.statusCode).toBe(200); expect(valid.cookies[0]!.name).toBe('n4_session'); expect(cleared(valid)).toBe(true); expect((await stored(old.id)).state).toBe('revoked');
  });
  it('browser completion repairs a foreign proof only after its signature and single-use challenge succeed', async () => {
    const a = await actor(), old = await bind(a), b = await actor(null);
    const challenge = await post('/api/v1/auth/telegram/browser/challenge', cookie(b)), nonce = challenge.json().data.nonce, before = await stored(old.id);
    const invalid = await post('/api/v1/auth/telegram/browser', cookie(b, old.cookie), widget('invalid')); expect(invalid.statusCode).toBe(401); expect(await stored(old.id)).toEqual(before);
    const valid = await post('/api/v1/auth/telegram/browser', cookie(b, old.cookie), widget(nonce)); expect(valid.statusCode).toBe(200); expect(cleared(valid)).toBe(true); expect((await stored(old.id)).state).toBe('revoked');
  });
  it('pending registration establishes a new anonymous session and retires only its old container proof before any account exists', async () => {
    const a = await actor(), old = await bind(a), email = 'pending-pwa-fix@example.test';
    const issued = await post('/api/v1/auth/register', cookie(undefined, old.cookie), { email, password }); expect(issued.statusCode).toBe(202); expect(issued.cookies[0]!.name).toBe('n4_session'); expect(cleared(issued)).toBe(true);
    expect((await stored(old.id)).state).toBe('revoked'); expect((await pool.query('SELECT id FROM account WHERE email=$1', [email])).rowCount).toBe(0);
    expect((await pool.query('SELECT account_id FROM device_session WHERE cookie_token_hash=$1', [hash(issued.cookies[0]!.value)])).rows[0]!.account_id).toBeNull();
  });
  it('cross-browser registration proof repairs the foreign binding only after the actual password and token proof', async () => {
    const a = await actor(), old = await bind(a), issuing = await actor(null), consumer = await actor(null), email = 'proof-pwa-fix@example.test';
    expect((await post('/api/v1/auth/register', cookie(issuing), { email, password })).statusCode).toBe(202); const token = capturedToken(), before = await stored(old.id);
    const invalid = await post('/api/v1/auth/register/confirm', cookie(consumer, old.cookie), { token, password: 'wrong-password' }); expect(invalid.statusCode).toBe(410); expect(await stored(old.id)).toEqual(before);
    const completed = await post('/api/v1/auth/register/confirm', cookie(consumer, old.cookie), { token, password }); expect(completed.statusCode).toBe(201); expect(cleared(completed)).toBe(true); expect((await stored(old.id)).state).toBe('revoked');
    expect((await pool.query('SELECT email_verified_at FROM account WHERE email=$1', [email])).rows[0]!.email_verified_at).toBeInstanceOf(Date);
  });
  it('existing email verification repairs the foreign proof only after valid same-account proof', async () => {
    const a = await actor(), old = await bind(a), b = await actor(); await pool.query('UPDATE account SET email_verified_at=NULL WHERE id=$1', [b.account]);
    expect((await post('/api/v1/auth/email-verification/send', cookie(b))).statusCode).toBe(202); const token = capturedToken(), before = await stored(old.id);
    const invalid = await post('/api/v1/auth/email-verification/confirm', cookie(b, old.cookie), { token: randomBytes(32).toString('base64url') }); expect(invalid.statusCode).toBe(410); expect(await stored(old.id)).toEqual(before);
    const completed = await post('/api/v1/auth/email-verification/confirm', cookie(b, old.cookie), { token }); expect(completed.statusCode).toBe(200); expect(cleared(completed)).toBe(true); expect((await stored(old.id)).state).toBe('revoked');
  });
  it('consent session creation repairs only on valid consent and rolls back an invalid-version mutation', async () => {
    const a = await actor(), old = await bind(a), before = await stored(old.id), sessions = (await pool.query('SELECT id FROM device_session')).rowCount;
    const invalid = await post('/api/v1/consent', cookie(undefined, old.cookie), { decision: 'grant', consent_version: 'unknown', consent_text_hash: 'invalid' }); expect(invalid.statusCode).toBe(422); expect(invalid.cookies).toEqual([]); expect(await stored(old.id)).toEqual(before); expect((await pool.query('SELECT id FROM device_session')).rowCount).toBe(sessions);
    const valid = await post('/api/v1/consent', cookie(undefined, old.cookie), { decision: 'grant', consent_version: '2026-09-v1', consent_text_hash: computeConsentTextHash('2026-09-v1') }); expect(valid.statusCode).toBe(200); expect(valid.cookies[0]!.name).toBe('n4_session'); expect(cleared(valid)).toBe(true); expect((await stored(old.id)).state).toBe('revoked');
  });
  it('a late login transaction failure rolls back old-proof revocation and emits no reset cookies', async () => {
    const a = await actor(), old = await bind(a), b = await actor(), before = await stored(old.id), sessions = (await pool.query('SELECT id FROM device_session')).rowCount;
    await pool.query(`CREATE FUNCTION pwa_fix_fail_link() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic refusal'; END $$`);
    await pool.query(`CREATE TRIGGER pwa_fix_fail_link BEFORE UPDATE OF account_id ON device_session FOR EACH ROW EXECUTE FUNCTION pwa_fix_fail_link()`);
    try { const failed = await post('/api/v1/auth/login', cookie(undefined, old.cookie), { email: b.email, password }); expect(failed.statusCode).toBe(503); expect(failed.cookies).toEqual([]); expect(await stored(old.id)).toEqual(before); expect((await pool.query('SELECT id FROM device_session')).rowCount).toBe(sessions); }
    finally { await pool.query('DROP TRIGGER pwa_fix_fail_link ON device_session'); await pool.query('DROP FUNCTION pwa_fix_fail_link()'); }
  });
  it('the actual preferences prepare flow recovers a missing short session through real API and cookie updates without permission or old state', async () => {
    const a = await actor(), old = await bind(a), jar: Record<string, string> = { n4_pwa_install: old.cookie }, calls: string[] = [];
    const fetcher: typeof fetch = async (target, options) => {
      const path = String(target), method = options?.method === 'POST' ? 'POST' : 'GET'; calls.push(path);
      const h = Object.fromEntries(new Headers(options?.headers)); if (method === 'POST') h.origin = origin;
      const response = await app.inject({ method, url: path, headers: h, cookies: jar, ...(options?.body ? { payload: String(options.body) } : {}) });
      for (const c of response.cookies) { if (c.maxAge === 0) delete jar[c.name]; else jar[c.name] = c.value; }
      return new Response(response.body, { status: response.statusCode, headers: { 'content-type': 'application/json' } });
    };
    const prepared = await prepareReminderUi(undefined, fetcher); expect(prepared.available).toBe(true);
    if (prepared.available) expect(prepared.current).toMatchObject({ state: 'unbound', preferences: null, subscription_active: false });
    expect(calls.filter(p => p === '/api/v1/auth/device')).toHaveLength(1); expect(jar.n4_pwa_install).not.toBe(old.cookie); expect((await stored(old.id)).state).toBe('revoked');
  });
});
