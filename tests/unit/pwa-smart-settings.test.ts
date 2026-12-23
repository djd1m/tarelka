import { describe, expect, it } from 'vitest';
import { parsePwaMeal } from '../../packages/shared/src/pwa-meal.js';
import { pauseUntilTomorrow, retimeMeal, scheduleSummary, switchMeal } from '../../apps/web/app/pwa/smart-settings.js';
import { suggestedReminderPreferences, validateReminderDraft, ReminderUiError, reminderUiMessage } from '../../apps/web/app/pwa/reminder-request.js';

const timezone = 'Europe/Moscow';
const prefs = suggestedReminderPreferences(timezone);
const now = Date.parse('2026-12-16T10:00:15Z');
const once = { enabled: true, mode: 'once', time: '12:50', once_at: '2026-12-17T09:50:00.000Z' } as const;

describe('compact reminder settings', () => {
  it('only enables weekday repeats on an explicit switch and preserves legacy daily schedules', () => {
    const daily = { enabled: true, time: '12:30' };
    expect(switchMeal(prefs.lunch, true)).toEqual({ ...daily, mode: 'weekdays' });
    expect(switchMeal(daily, true)).toBe(daily);
    expect(switchMeal(switchMeal(daily, false), true, daily)).toEqual(daily);
    expect(scheduleSummary({ ...prefs, lunch: daily }, now)).toContain('Каждый день');
    expect(scheduleSummary({ ...prefs, lunch: switchMeal(prefs.lunch, true) }, now)).toContain('По будням');
  });
  it('keeps a one-shot on undo and removes its deadline on explicit cancellation', () => {
    const disabled = switchMeal(once, false);
    expect(disabled).toEqual({ enabled: false, time: '12:50' });
    expect(switchMeal(disabled, true, once)).toEqual(once);
    expect(scheduleSummary({ ...prefs, lunch: once }, now)).toContain('Один раз');
    expect(scheduleSummary({ ...prefs, lunch: disabled }, now)).toContain('выключены');
  });
  it('retimes the same calendar date in the saved time zone and checks expiry', () => {
    const lunch = retimeMeal(once, '13:10', timezone);
    expect(lunch).toEqual({ ...once, time: '13:10', once_at: '2026-12-17T10:10:00.000Z' });
    expect(validateReminderDraft({ ...prefs, lunch }, now).lunch).toEqual(lunch);
    expect(() => validateReminderDraft({ ...prefs, lunch }, Date.parse(lunch.once_at!))).toThrow();
    expect(retimeMeal(prefs.dinner, '18:30', timezone)).toEqual({ enabled: false, time: '18:30' });
  });
  it('handles local daylight-saving gaps and folds like the scheduling engine', () => {
    const zone = 'America/New_York';
    const gap = retimeMeal({ ...once, time: '01:30', once_at: '2026-03-08T06:30:00Z' }, '02:30', zone);
    expect(parsePwaMeal(gap, zone)).toBeNull();
    const fold = retimeMeal({ ...once, time: '00:30', once_at: '2026-11-01T04:30:00Z' }, '01:30', zone);
    expect(fold.once_at).toBe('2026-11-01T05:30:00.000Z');
  });
  it('pauses until the next local midnight rather than a fixed 24-hour delay', () => {
    expect(pauseUntilTomorrow(timezone, now)).toBe('2026-12-16T21:00:00.000Z');
    expect(pauseUntilTomorrow('Asia/Kathmandu', Date.parse('2026-12-31T18:14:59.600Z'))).toBe('2026-12-31T18:15:00.000Z');
    expect(pauseUntilTomorrow('Europe/Berlin', Date.parse('2026-03-29T00:01:00Z'))).toBe('2026-03-29T22:00:00.000Z');
    expect(scheduleSummary({ ...prefs, lunch: once, paused_until: pauseUntilTomorrow(timezone, now) }, now)).toContain('Пауза');
  });
  it('distinguishes a delivery limit from a stale settings conflict', () => {
    expect(reminderUiMessage(new ReminderUiError(409, 'pwa_reminder_limit'))).toContain('приёма пищи');
    expect(reminderUiMessage(new ReminderUiError(409, 'changed_binding'))).toContain('Настройки изменились');
  });
});
