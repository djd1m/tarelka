import { describe, expect, it, vi } from 'vitest';
import type { PwaCurrentState } from '@n4/shared';
import { parseReminderActor, suggestedReminderPreferences } from '../../apps/web/app/pwa/reminder-request';
import { parsePilotDiagnostics, pilotStatus, readPilotDiagnostics, suggestPilotTime } from '../../apps/web/app/pwa/reminder-pilot';

const now = Date.parse('2026-12-16T08:13:52.000Z');
const preferences = { ...suggestedReminderPreferences('Asia/Kathmandu'), lunch: { enabled: true, time: '12:30' } };
const current: PwaCurrentState = {
  state: 'active', subscription_active: true, preferences, generation: 3, preference_version: 12, prompt_category: null,
};
const meal = { category: 'lunch', scheduled_at: '2026-12-16T08:18:00.000Z' } as const;
const last = { ...meal, status: 'accepted', reason: null } as const;
const report = { generation: 3, preference_version: 12, next: meal, last };
const response = (data: unknown) => new Response(JSON.stringify({ data }));

describe('owner reminder setup', () => {
  it('only admits an authenticated owner with a current session', () => {
    expect(parseReminderActor({ authenticated: true, owner: true }).owner).toBe(true);
    for (const actor of [{ authenticated: false, owner: true }, { authenticated: true, owner: 'true' },
      { authenticated: true }, { authenticated: true, owner: true, session_reset_required: true }]) {
      expect(parseReminderActor(actor).owner).toBeUndefined();
    }
  });
  it('suggests a time in the selected zone without modifying any schedule or contacting the server', () => {
    const original = structuredClone(preferences);
    const fetch = vi.spyOn(globalThis, 'fetch');
    try {
      expect(suggestPilotTime(preferences, now)).toEqual({ time: '14:03' });
      expect(suggestPilotTime({ ...preferences, timezone: 'UTC', quiet: { start: '22:00', end: '22:00' } },
        Date.parse('2026-12-16T23:57:10Z'))).toEqual({ time: '00:02' });
      expect(preferences).toEqual(original);
      expect(fetch).not.toHaveBeenCalled();
    } finally { fetch.mockRestore(); }
  });
  it('checks pause and quiet hours at the target minute including midnight and half-open boundaries', () => {
    expect(suggestPilotTime({ ...preferences, timezone: 'UTC' }, now)).toMatchObject({ error: expect.stringContaining('тихие часы') });
    expect(suggestPilotTime({ ...preferences, quiet: { start: '14:03', end: '15:00' } }, now)).toHaveProperty('error');
    expect(suggestPilotTime({ ...preferences, quiet: { start: '12:00', end: '14:03' } }, now)).toEqual({ time: '14:03' });
    expect(suggestPilotTime({ ...preferences, paused_until: '2026-12-16T08:18:01Z' }, now)).toHaveProperty('error');
    expect(suggestPilotTime({ ...preferences, paused_until: '2026-12-16T08:18:00Z' }, now)).toEqual({ time: '14:03' });
    expect(suggestPilotTime({ ...preferences, timezone: 'Invalid/Zone' }, now)).toHaveProperty('error');
  });
});

describe('owner-only read-only diagnostics', () => {
  it('requires an active binding and makes a same-origin GET with no payload or cache', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => response(report));
    const signal = new AbortController().signal;
    expect(await readPilotDiagnostics({ ...current, subscription_active: false }, signal, fetch)).toBeNull();
    expect(await readPilotDiagnostics({ ...current, state: 'revoked' }, signal, fetch)).toBeNull();
    expect(await readPilotDiagnostics(current, signal, fetch)).toEqual(report);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toEqual(['/api/v1/pwa/current/diagnostics', {
      method: 'GET', cache: 'no-store', credentials: 'same-origin', signal,
    }]);
    expect(pilotStatus(last)).toContain('Сервис принял');
    expect(pilotStatus(last)).not.toMatch(/доставлено/i);
  });
  it('erases unavailable reports and ignores stale responses even if a transport ignores abort', async () => {
    for (const stale of [{ ...report, generation: 4 }, { ...report, preference_version: 13 }]) {
      expect(await readPilotDiagnostics(current, new AbortController().signal, async () => response(stale))).toBeNull();
    }
    const controller = new AbortController();
    expect(await readPilotDiagnostics(current, controller.signal, async () => {
      controller.abort();
      return response(report);
    })).toBeNull();
    expect(await readPilotDiagnostics(current, new AbortController().signal, async () =>
      new Response(JSON.stringify({ error: { code: 'not_found' } }), { status: 404 }))).toBeNull();
  });
  it('rejects unknown fields, arbitrary text, impossible dates and unknown categories', () => {
    for (const invalid of [{ ...report, owner: true }, { ...report, next: { ...meal, endpoint: 'hidden' } },
      { ...report, last: { ...last, status: 'delivered' } }, { ...report, last: { ...last, reason: 'quiet' } },
      { ...report, next: { ...meal, scheduled_at: '2026-02-31T02:25:00Z' } },
      { ...report, next: { ...meal, category: 'breakfast' } }]) {
      expect(() => parsePilotDiagnostics(invalid, current)).toThrow();
    }
    expect(parsePilotDiagnostics({ ...report, next: null, last: null }, current).next).toBeNull();
    expect(pilotStatus({ ...last, status: 'skipped', reason: 'quiet' })).toContain('тихих часов');
    expect(pilotStatus({ ...last, status: 'delivery_unknown' })).toContain('Не удалось подтвердить');
  });
});
