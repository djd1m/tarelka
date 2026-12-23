import type { PwaCurrentState, PwaPreferences, PwaPushDiagnostics } from '@n4/shared';
import { reminderRequest, ReminderUiError, validateReminderDraft } from './reminder-request';

export function inQuietHours(time: string, { start, end }: PwaPreferences['quiet']): boolean {
  return start !== end && (start < end ? time >= start && time < end : time >= start || time < end);
}

/** Suggest a wall-clock minute only. The caller still chooses a meal and confirms the daily schedule. */
export function suggestPilotTime(draft: PwaPreferences, now = Date.now()): { time: string } | { error: string } {
  try {
    validateReminderDraft(draft, now);
    const at = Math.floor(now / 60_000) * 60_000 + 5 * 60_000;
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone: draft.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(at);
    if (draft.paused_until && Date.parse(draft.paused_until) > at) {
      return { error: 'Через 5 минут ещё будет действовать пауза. Выберите более позднее время.' };
    }
    if (inQuietHours(time, draft.quiet)) {
      return { error: 'В ' + time + ' действуют тихие часы. Выберите время за их пределами.' };
    }
    return { time };
  } catch {
    return { error: 'Проверьте часовой пояс, время и дату паузы.' };
  }
}

function invalid(): never { throw new ReminderUiError(502, 'invalid_response'); }
function fields(input: unknown, names: string[]): Record<string, unknown> {
  if (input === null || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== names.length || !names.every(name => Object.hasOwn(input, name))) invalid();
  return input as Record<string, unknown>;
}
function occurrence(row: Record<string, unknown>) {
  const { category, scheduled_at } = row;
  if (category !== 'lunch' && category !== 'dinner') invalid();
  if (typeof scheduled_at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(scheduled_at) ||
      !Number.isFinite(Date.parse(scheduled_at)) ||
      new Date(scheduled_at).toISOString().replace('.000Z','Z') !== scheduled_at.replace('.000Z','Z')) invalid();
  return { category, scheduled_at } as const;
}

export function parsePilotDiagnostics(value: unknown, expected: PwaCurrentState): PwaPushDiagnostics {
  const data = fields(value, ['generation', 'preference_version', 'next', 'last']);
  if (expected.state !== 'active' || !expected.subscription_active ||
      data.generation !== expected.generation || data.preference_version !== expected.preference_version) {
    throw new ReminderUiError(409, 'changed_binding');
  }
  const next = data.next === null ? null : occurrence(fields(data.next, ['category', 'scheduled_at']));
  const base = { generation: expected.generation, preference_version: expected.preference_version, next };
  if (data.last === null) return { ...base, last: null };
  const last = fields(data.last, ['category', 'scheduled_at', 'status', 'reason']);
  const { status, reason } = last;
  if (status !== 'queued' && status !== 'sending' && status !== 'accepted' && status !== 'skipped' &&
      status !== 'failed' && status !== 'delivery_unknown') invalid();
  if (reason !== null && (status !== 'skipped' ||
      (reason !== 'quiet' && reason !== 'paused' && reason !== 'cooldown' && reason !== 'daily_cap' && reason !== 'expired'))) invalid();
  return { ...base, last: { ...occurrence(last), status, reason } };
}

export async function readPilotDiagnostics(current: PwaCurrentState, signal: AbortSignal, fetcher: typeof fetch = fetch) {
  if (signal.aborted || current.state !== 'active' || !current.subscription_active) return null;
  try {
    const response = await reminderRequest('/api/v1/pwa/current/diagnostics', { signal }, fetcher);
    return signal.aborted ? null : parsePilotDiagnostics(response, current);
  } catch (error) {
    if (signal.aborted || (error instanceof ReminderUiError && [401, 403, 404, 409].includes(error.status))) return null;
    throw error;
  }
}

export function pilotStatus(last: PwaPushDiagnostics['last']): string {
  if (!last) return 'Проверок этого расписания пока не было.';
  switch (last.status) {
    case 'accepted': return 'Сервис принял уведомление. Проверьте, появилось ли оно на устройстве.';
    case 'queued': return 'Уведомление в очереди.';
    case 'sending': return 'Отправляем уведомление.';
    case 'failed': return 'Отправить уведомление не удалось.';
    case 'delivery_unknown': return 'Не удалось подтвердить отправку.';
    case 'skipped': return last.reason === null ? 'Отправка пропущена.' : {
      quiet: 'Отправка пропущена из-за тихих часов.',
      paused: 'Отправка пропущена из-за паузы.',
      cooldown: 'Напоминания об одном приёме пищи разделяет не менее 20 часов.',
      daily_cap: 'Достигнут лимит в два напоминания за сутки по UTC.',
      expired: 'С момента напоминания прошло 15 минут. Отправка отменена.',
    }[last.reason];
  }
}
