import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPwaRepository, nextPwaOccurrence, type DbPool } from '@n4/db';
import type { PwaPreferences, PwaMealChoice } from '@n4/shared';
import { createPwaDispatchRepository, pwaWallTime } from '../../packages/db/src/pwa/dispatch.js';
import { migratedPool, seedPhoto, seedSession, truncateAll } from '../helpers/db.js';

let pool: DbPool;
beforeAll(async () => { pool = await migratedPool('n4-smart-push'); });
beforeEach(async () => { await truncateAll(pool); });
afterAll(async () => { await pool.end(); });

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const vapid = 'test-smart';
const minute = 60_000;
function once(fromNow = 15 * minute): PwaMealChoice {
  const once_at = new Date(Date.now() + fromNow).toISOString();
  return { enabled: true, mode: 'once', once_at, time: once_at.slice(11, 16) };
}

// Synthetic sealed tuple. These tests never construct a transport or send a notification.
async function bind(lunch = once(), signedIn = false) {
  const account = signedIn ? (await pool.query<{ id: string }>(
    'INSERT INTO account(telegram_user_id) VALUES($1) RETURNING id', [randomUUID()])).rows[0]!.id : null;
  const sessionHash = hash(randomUUID());
  const session = (await pool.query<{ id: string }>(`INSERT INTO device_session(cookie_token_hash,ip_prefix,anonymous_diary_expires_at,account_id)
    VALUES($1,'198.18.1.0/24',clock_timestamp()+interval '7 days',$2) RETURNING id`, [sessionHash, account])).rows[0]!.id;
  const repo = createPwaRepository(pool, { sealSecret: () => ({
    endpointDigest: hash(randomUUID()), ciphertext: randomBytes(32), keyId: 'data-test',
    nonce: randomBytes(12), tag: randomBytes(16), vapidKeyId: vapid,
  }) });
  const bootstrap = await repo.bootstrap({ sessionHash, key: randomUUID(), requestHash: hash('{}') });
  const proof = () => ({ sessionHash, installHash: hash(bootstrap.issuedToken!), key: randomUUID(), requestHash: hash(randomUUID()) });
  const preferences: PwaPreferences = {
    timezone: 'UTC', lunch, dinner: { enabled: false, time: '18:30' }, quiet: { start: '00:00', end: '00:00' },
    paused_until: null, show_remaining: false,
  };
  const initial = await repo.optIn(proof(), {
    expected_generation: 1, confirm_rebind: false, preferences,
    subscription: { endpoint: 'https://fixture.invalid', expirationTime: null, keys: { p256dh: 'unused', auth: 'unused' } },
  });
  const current = () => repo.current(proof());
  const update = (patch: Partial<PwaPreferences>, version = 1) => repo.preferences(proof(), {
    expected_generation: 1, expected_version: version, preferences: { ...preferences, ...patch },
  });
  return { session, account, initial, current, update, dispatch: createPwaDispatchRepository(pool) };
}

// Simulate the passage of time without sleeping. Keep the UTC deadline, local
// clock and request time aligned, including across midnight.
async function dueOneShot(horizonMinutes = 15, delay = 1000) {
  const due = new Date(Date.now() - delay);
  const local = due.toISOString().slice(11, 16);
  await pool.query(`UPDATE pwa_schedule SET next_due_at=$1, once_at=$1, local_time=$2, requested_at=$3
    WHERE category='lunch' AND mode='once'`, [due, local, new Date(due.getTime() - horizonMinutes * minute)]);
  return local;
}
async function scan(session: string, account: string | null, ageMinutes = 0, status = 'done') {
  const photo = await seedPhoto(pool, session, randomUUID());
  await pool.query(`INSERT INTO recognition(device_session_id,account_id,photo_id,status,created_at)
    VALUES($1,$2,$3,$4,clock_timestamp()-$5::int*interval '1 minute')`, [session, account, photo, status, ageMinutes]);
}
async function dispatchResult() {
  return (await pool.query('SELECT status,terminal_reason,attempts FROM pwa_dispatch')).rows;
}

async function trial(b: Awaited<ReturnType<typeof bind>>, used: number, complete = true) {
  const { id } = (await pool.query<{ id: string }>(
    'INSERT INTO free_trial_budget(used,historical_coverage_complete) VALUES($1,$2) RETURNING id', [used, complete])).rows[0]!;
  await pool.query('UPDATE device_session SET free_trial_budget_id=$2 WHERE id=$1', [b.session, id]);
  if (b.account) await pool.query('UPDATE account SET free_trial_budget_id=$2 WHERE id=$1', [b.account, id]);
  return id;
}

describe('smart meal reminders, real PostgreSQL scheduling and admission', () => {
  it('uses the local weekday and first wall-clock instant, including a weekend offset change', () => {
    expect(nextPwaOccurrence(new Date('2027-03-26T14:00:00Z'), 'Europe/Berlin', '12:50', 'weekdays').toISOString())
      .toBe('2027-03-29T10:50:00.000Z');
    expect(nextPwaOccurrence(new Date('2026-12-11T11:00:00Z'), 'Pacific/Kiritimati', '12:50', 'weekdays').toISOString())
      .toBe('2026-12-13T22:50:00.000Z');
  });

  it('consumes tomorrow once across two workers and offers weekdays only after a recent send', async () => {
    const choice = once(24 * 60 * minute), b = await bind(choice);
    expect(b.initial.preferences?.lunch).toEqual(choice);
    const time = await dueOneShot(24 * 60);
    expect((await b.current()).preferences?.lunch).toEqual({ enabled: false, time });
    const enqueues = await Promise.all([b.dispatch.enqueueDue(true), b.dispatch.enqueueDue(true)]);
    expect(enqueues.sort()).toEqual([0, 1]);
    expect((await pool.query("SELECT next_due_at FROM pwa_schedule WHERE category='lunch'")).rows[0]?.next_due_at).toBeNull();
    expect((await b.current()).repeat_eligible).toBeUndefined();
    const [claim] = await b.dispatch.claim(true, randomUUID());
    expect(await b.dispatch.admit(claim!, true, vapid)).not.toBeNull();
    await b.dispatch.complete(claim!, { kind: 'accepted' });
    expect(await b.current()).toMatchObject({ repeat_eligible: true, prompt_category: 'lunch', preferences: { lunch: { enabled: false, time } } });
    expect(await b.dispatch.enqueueDue(true)).toBe(0);
    await expect(b.update({ lunch: once() })).rejects.toMatchObject({ code: 'pwa_reminder_limit' });
    const recurring = { enabled: true, time, mode: 'weekdays' } as const;
    const saved = await b.update({ lunch: recurring });
    expect(saved.preferences?.lunch).toEqual(recurring);
    expect(saved.repeat_eligible).toBeUndefined();
    expect(saved.prompt_category).toBeNull();
    const row = (await pool.query<{ next_due_at: Date }>("SELECT next_due_at FROM pwa_schedule WHERE category='lunch'")).rows[0]!;
    expect(row.next_due_at.getUTCDay()).toBeGreaterThanOrEqual(1);
    expect(row.next_due_at.getUTCDay()).toBeLessThanOrEqual(5);
    expect(pwaWallTime(row.next_due_at, 'UTC').time).toBe(time);
  });

  it('does not disclose or reuse a guest photo from another session, failed scans, or a previous meal', async () => {
    const b = await bind();
    await dueOneShot();
    const other = await seedSession(pool, randomUUID());
    await scan(other.id, null);
    await scan(b.session, null, 25);
    await scan(b.session, null, 1, 'refused');
    await scan(b.session, null, 1, 'failed');
    await b.dispatch.enqueueDue(true);
    const [claim] = await b.dispatch.claim(true, randomUUID());
    const admission = await b.dispatch.admit(claim!, true, vapid);
    expect(Object.keys(admission!.payload).sort()).toEqual(['category', 'event_id', 'expires_at', 'v']);
    await b.dispatch.complete(claim!, { kind: 'accepted' });
    expect((await b.current()).prompt_category).toBe('lunch');
    expect((await b.current()).repeat_eligible).toBeUndefined();
  });

  it('checks a guest in-flight scan even after leasing a timer', async () => {
    const b = await bind();
    await dueOneShot();
    await b.dispatch.enqueueDue(true);
    const [claim] = await b.dispatch.claim(true, randomUUID());
    await scan(b.session, null, 0, 'queued');
    expect(await b.dispatch.admit(claim!, true, vapid)).toBeNull();
    expect(await dispatchResult()).toEqual([{ status: 'skipped', terminal_reason: 'already_logged', attempts: 0 }]);
    expect(await b.dispatch.enqueueDue(true)).toBe(0);
    expect((await b.current()).prompt_category).toBeNull();
  });

  it('suppresses after a confirmed photo on a second device of the same account', async () => {
    const b = await bind(once(), true);
    await dueOneShot(24 * 60);
    const other = await seedSession(pool, randomUUID());
    await pool.query('UPDATE device_session SET account_id=$2 WHERE id=$1', [other.id, b.account]);
    await scan(other.id, b.account, 7);
    await b.dispatch.enqueueDue(true);
    const [claim] = await b.dispatch.claim(true, randomUUID());
    expect(await b.dispatch.admit(claim!, true, vapid)).toBeNull();
    expect(await dispatchResult()).toEqual([{ status: 'skipped', terminal_reason: 'already_logged', attempts: 0 }]);
  });

  it('ignores a photo older than 90 minutes and checks again before a retry', async () => {
    const b = await bind();
    await dueOneShot(24 * 60);
    await scan(b.session, null, 91);
    await b.dispatch.enqueueDue(true);
    const [first] = await b.dispatch.claim(true, randomUUID());
    expect(await b.dispatch.admit(first!, true, vapid)).not.toBeNull();
    await b.dispatch.complete(first!, { kind: 'retry' });
    await pool.query("UPDATE pwa_dispatch SET not_before=clock_timestamp()-interval '1 second'");
    const [retry] = await b.dispatch.claim(true, randomUUID());
    await scan(b.session, null);
    expect(await b.dispatch.admit(retry!, true, vapid)).toBeNull();
    expect(await dispatchResult()).toEqual([{ status: 'skipped', terminal_reason: 'already_logged', attempts: 1 }]);
    expect((await b.current()).repeat_eligible).toBeUndefined();
  });

  it('rechecks deadlines after locking and retains the timer start when only privacy changes', async () => {
    const b = await bind();
    const start = async () => (await pool.query("SELECT requested_at FROM pwa_schedule WHERE category='lunch'")).rows[0]!.requested_at;
    const before = await start();
    expect(before).toBeInstanceOf(Date);
    await expect(b.update({ lunch: once(-minute) })).rejects.toMatchObject({ code: 'pwa_invalid_body' });
    await expect(b.update({ lunch: once(37 * 60 * minute) })).rejects.toMatchObject({ code: 'pwa_invalid_body' });
    const choice = once();
    await expect(b.update({ lunch: { ...choice, time: choice.time === '12:30' ? '12:31' : '12:30' } }))
      .rejects.toMatchObject({ code: 'pwa_invalid_body' });
    await b.update({ show_remaining: true });
    expect(await start()).toEqual(before);
  });

  it('never sends a paused one-shot later as catch-up', async () => {
    const b = await bind();
    await b.update({ paused_until: new Date(Date.now() + 60 * minute).toISOString() });
    await dueOneShot();
    await b.dispatch.enqueueDue(true);
    expect(await dispatchResult()).toEqual([{ status: 'skipped', terminal_reason: 'paused', attempts: 0 }]);
    expect(await b.dispatch.claim(true, randomUUID())).toEqual([]);
    expect(await b.dispatch.enqueueDue(true)).toBe(0);
    expect((await b.current()).preferences?.lunch.enabled).toBe(false);
  });

  it.each([false, true])('skips a known exhausted trial with show_remaining=%s without exposing or debiting quota', async show => {
    const b = await bind(once(), show);
    if (show) await b.update({ show_remaining: true });
    await dueOneShot();
    await b.dispatch.enqueueDue(true);
    const [claim] = await b.dispatch.claim(true, randomUUID());
    await trial(b, 10, show); // Partial coverage also proves exhaustion once ten charges are known.
    expect(await b.dispatch.admit(claim!, true, vapid)).toBeNull();
    expect(await dispatchResult()).toEqual([{ status: 'skipped', terminal_reason: 'disabled', attempts: 0 }]);
    expect((await pool.query('SELECT used FROM free_trial_budget')).rows).toEqual([{ used: 10 }]);
    expect((await pool.query('SELECT payload_snapshot FROM pwa_dispatch')).rows).toEqual([{ payload_snapshot: null }]);
    expect(await b.dispatch.enqueueDue(true)).toBe(0);
  });

  it('rechecks remaining quota on retry, even when it must stay off the lock screen', async () => {
    const b = await bind(once(), true);
    const id = await trial(b, 9);
    await dueOneShot();
    await b.dispatch.enqueueDue(true);
    const [first] = await b.dispatch.claim(true, randomUUID());
    const admitted = await b.dispatch.admit(first!, true, vapid);
    expect(admitted!.payload).not.toHaveProperty('free_remaining');
    await b.dispatch.complete(first!, { kind: 'retry' });
    await pool.query("UPDATE pwa_dispatch SET not_before=clock_timestamp()-interval '1 second'");
    const [retry] = await b.dispatch.claim(true, randomUUID());
    await pool.query('UPDATE free_trial_budget SET used=10 WHERE id=$1', [id]);
    expect(await b.dispatch.admit(retry!, true, vapid)).toBeNull();
    expect(await dispatchResult()).toEqual([{ status: 'skipped', terminal_reason: 'disabled', attempts: 1 }]);
  });

  it('allows paid access after trial exhaustion and omits the free trial number', async () => {
    const b = await bind(once(), true);
    await b.update({ show_remaining: true });
    await trial(b, 10);
    await dueOneShot();
    await b.dispatch.enqueueDue(true);
    const [claim] = await b.dispatch.claim(true, randomUUID());
    await pool.query(`INSERT INTO subscription(account_id,status,price_minor,current_period_start,current_period_end,provider)
      VALUES($1,'canceled',97000,clock_timestamp(),clock_timestamp()+interval '1 day','fake')`, [b.account]);
    const admitted = await b.dispatch.admit(claim!, true, vapid);
    expect(admitted!.payload).not.toHaveProperty('free_remaining');
  });

  it('rejects a stale wall time after the zone changes and does not reschedule the timer', async () => {
    const b = await bind();
    await dueOneShot();
    await b.dispatch.enqueueDue(true);
    const [claim] = await b.dispatch.claim(true, randomUUID());
    // Simulate inconsistent stored data even if the usual preference version guard did not fire.
    await pool.query("UPDATE pwa_preference SET timezone='Europe/Moscow'");
    expect(await b.dispatch.admit(claim!, true, vapid)).toBeNull();
    expect(await dispatchResult()).toEqual([{ status: 'skipped', terminal_reason: 'stale_preferences', attempts: 0 }]);
    expect(await b.dispatch.enqueueDue(true)).toBe(0);
  });

  it('preserves the original daily wire format and delivery policy', async () => {
    const daily = { time: '12:00', enabled: true };
    const b = await bind(daily);
    await scan(b.session, null, 2);
    await pool.query("UPDATE pwa_schedule SET next_due_at=clock_timestamp()-interval '1 second' WHERE category='lunch'");
    await b.dispatch.enqueueDue(true);
    const [claim] = await b.dispatch.claim(true, randomUUID());
    expect(await b.dispatch.admit(claim!, true, vapid)).not.toBeNull();
    expect((await b.current()).preferences?.lunch).toEqual(daily);
    expect((await b.current()).repeat_eligible).toBeUndefined();
  });
});
