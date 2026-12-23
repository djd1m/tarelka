import { describe, expect, it } from 'vitest';
import { parsePwaPreferences } from '../../apps/api/src/pwa/validation.js';
import { parseReminderCurrent, validateReminderDraft, suggestedReminderPreferences } from '../../apps/web/app/pwa/reminder-request.js';

const now = Date.parse('2026-12-16T09:55:30.000Z');
const once = { enabled: true, mode: 'once', time: '12:50', once_at: '2026-12-17T09:50:00.000Z' };
const prefs = { ...suggestedReminderPreferences('Europe/Moscow'), lunch: once };
describe('smart reminders wire format', () => {
  it('preserves local time, absolute one-shot deadline, weekdays and legacy daily schedule', () => {
    for (const lunch of [once, { enabled: true, mode: 'weekdays', time: '12:50' }, { enabled: true, time: '12:50' }]) {
      const expected = { ...prefs, lunch };
      expect(parsePwaPreferences(expected, now)).toEqual(expected);
      expect(validateReminderDraft(expected, now)).toEqual(expected);
    }
  });
  it('rejects expired, too distant, inconsistent local time, mixed and unknown schedules on both sides', () => {
    for (const change of [{ enabled: false }, { mode: 'weekdays' }, { mode: 'daily' }, { mode: 'bad' },
      { time: '10:50' }, { once_at: '2026-12-16T09:50:00Z' }, { once_at: '2026-12-20T09:50:00Z' },
      { once_at: '2026-12-17T09:50:00+00:00' }, { once_at: undefined }, { extra: 'extra' }]) {
      const invalid = { ...prefs, lunch: { ...once, ...change } };
      expect(() => parsePwaPreferences(invalid, now)).toThrow();
      expect(() => validateReminderDraft(invalid, now)).toThrow();
    }
  });
  it('only accepts an explicit repeat signal on a matching active response', () => {
    const state = { subscription_active: true, generation: 1, preference_version: 1, state: 'active',
      prompt_category: 'lunch', preferences: suggestedReminderPreferences('UTC'), repeat_eligible: true };
    expect(parseReminderCurrent(state)).toEqual(state);
    expect(() => parseReminderCurrent({ ...state, prompt_category: null })).toThrow();
    expect(() => parseReminderCurrent({ ...state, repeat_eligible: 'yes' })).toThrow();
  });
});
