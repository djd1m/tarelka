import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PwaCurrentState } from '@n4/shared';
import { activateSmartOffer, canSchedule, planSmartOffer, smartContext } from '../../apps/web/app/pwa/smart-offer';
import { markFreshCapture, takeFreshCapture } from '../../apps/web/app/pwa/smart-offer-capture';
import { suggestedReminderPreferences, type PreparedReminder } from '../../apps/web/app/pwa/reminder-request';
import type { ReminderBrowser } from '../../apps/web/app/pwa/reminder-browser';

const prefs = suggestedReminderPreferences();
const date = (hour: number, minute: number, day = 16) => new Date(2026, 11, day, hour, minute).getTime();
const lunch = date(12, 55);
const unbound: PwaCurrentState = {
  generation: 1, state: 'unbound', preference_version: 0, preferences: null, subscription_active: false, prompt_category: null,
};
const current: PwaCurrentState = {
  ...unbound, state: 'active', preference_version: 7, preferences: prefs, subscription_active: true,
};
const key = new Uint8Array(65);
key[0] = 4;
const capabilities = { available: true, reason: 'available', public_key: Buffer.from(key).toString('base64url'), vapid_key_id: 'test' } as const;
const prepared = (state: PwaCurrentState): PreparedReminder => ({
  available: true, actor: { resetRequired: false }, capabilities, current: state,
});
const browser = (permission: NotificationPermission = 'granted', existing = true): ReminderBrowser => ({
  permission: () => permission, requestPermission: vi.fn(async () => permission),
  registration: { pushManager: {} as PushManager },
  existing: existing ? { options: { applicationServerKey: key.buffer } } as PushSubscription : null,
});
const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

describe('Smart meal reminders', () => {
  it('only considers the fresh camera shot, never the processing completion time', () => {
    expect(planSmartOffer(prefs, null, lunch, date(13, 1))).toEqual({
      category: 'lunch', kind: 'tomorrow', meal: {
        enabled: true, mode: 'once', time: '12:50', once_at: new Date(date(12, 50, 17)).toISOString(),
      },
    });
    expect(planSmartOffer(prefs, null, lunch, date(13, 11))).toBeNull();
    expect(planSmartOffer(prefs, null, lunch, lunch - 1)).toBeNull();
    expect(planSmartOffer(prefs, null, date(8, 30), date(8, 30))).toBeNull();
    expect(planSmartOffer(prefs, null, date(18, 3), date(18, 3))?.meal.time).toBe('17:58');
  });

  it('keeps only a single one-use temporary fingerprint and clears it on a gallery upload', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (id: string) => values.get(id), setItem: (id: string, value: string) => values.set(id, value),
      removeItem: (id: string) => values.delete(id),
    });
    await markFreshCapture('test-id', lunch);
    expect([...values.values()].join('')).not.toContain('test-id');
    expect(await takeFreshCapture('test-id', lunch)).toEqual(lunch);
    expect(await takeFreshCapture('test-id', lunch)).toBeNull();
    await markFreshCapture('test-id', lunch);
    expect(await takeFreshCapture('another-id', lunch)).toBeNull();
    await markFreshCapture('test-id', lunch);
    await markFreshCapture('gallery');
    expect(await takeFreshCapture('test-id', lunch)).toBeNull();
    await markFreshCapture('test-id', lunch);
    expect(await takeFreshCapture('test-id', lunch + 16 * 60000)).toBeNull();
  });

  it('uses the exact tap + 15 min and avoids quiet hours, pause and existing meal schedules', () => {
    const now = date(18, 15) + 39870;
    expect(planSmartOffer(prefs, null, null, now)).toEqual({
      kind: 'cook', category: 'dinner',
      meal: { enabled: true, time: '18:30', mode: 'once', once_at: new Date(now + 900000).toISOString() },
    });
    expect(planSmartOffer(prefs, null, null, date(21, 45))).toBeNull();
    expect(planSmartOffer({ ...prefs, dinner: { enabled: true, time: '19:30' } }, current, null, now)).toBeNull();
    expect(planSmartOffer({ ...prefs, paused_until: new Date(now + 1000).toISOString() }, current, null, now)).toBeNull();
    expect(canSchedule('09:00', prefs)).toBe(true);
    expect(canSchedule('13:00', { ...prefs, quiet: { start: '12:00', end: '14:00' } })).toBe(false);
  });

  it('requires explicit eligibility after a prompt and never turns a timer into a schedule', () => {
    const delivered = { ...current, prompt_category: 'lunch' } as const;
    expect(planSmartOffer(prefs, delivered, lunch, lunch)).toBeNull();
    const eligible = { ...delivered, repeat_eligible: true } as const;
    expect(planSmartOffer(prefs, eligible, null, lunch)).toBeNull();
    expect(planSmartOffer(prefs, eligible, lunch, lunch)).toEqual({
      kind: 'weekdays', category: 'lunch', meal: { enabled: true, mode: 'weekdays', time: prefs.lunch.time },
    });
  });

  it('does not silently replace bindings, recover revoked installations or offer on a disabled pilot', () => {
    expect(smartContext({ available: false }, browser('default', false))).toBeNull();
    expect(smartContext({ available: false, needsBrowser: true }, browser())).toBeNull();
    expect(smartContext(prepared({ ...unbound, state: 'revoked' }), browser('default', false))).toBeNull();
    expect(smartContext(prepared(unbound), browser('denied', false))).toBeNull();
    expect(smartContext(prepared(current), browser('granted', false))).toBeNull();
    expect(smartContext(prepared(unbound), browser())).toBeNull();
  });

  it('asks permission in the same gesture before any bootstrap and respects refusal', async () => {
    const device = browser('default', false);
    const context = smartContext({ available: false, needsBrowser: true }, device)!;
    const fetcher = vi.fn<typeof fetch>();
    const result = activateSmartOffer(context, planSmartOffer(prefs, null, lunch, lunch)!, signal(), fetcher);
    expect(device.requestPermission).toHaveBeenCalledOnce();
    await expect(result).rejects.toMatchObject({ code: 'permission_default' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps the other meal and privacy choices on repeat and uses optimistic locking', async () => {
    const preferences = { ...prefs, show_remaining: true, dinner: { enabled: true, time: '19:32' } };
    const state = { ...current, preferences, prompt_category: 'lunch', repeat_eligible: true } as const;
    const device = browser();
    const context = smartContext(prepared(state), device)!;
    const offer = planSmartOffer(preferences, state, lunch, lunch)!;
    const changed = { ...preferences, lunch: offer.meal };
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({
      data: { ...current, preferences: changed, preference_version: 8 },
    }));
    const response = await activateSmartOffer(context, offer, signal(), fetcher);
    expect(device.requestPermission).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[0]).toBe('/api/v1/pwa/current/preferences');
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({
      expected_generation: 1, expected_version: 7, preferences: changed,
    });
    expect(response.preferences).toEqual(changed);
    const aborted = new AbortController();
    aborted.abort();
    await expect(activateSmartOffer(context, offer, aborted.signal, fetcher)).rejects.toMatchObject({ status: 409 });
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
