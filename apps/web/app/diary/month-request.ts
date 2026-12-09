import { moscowDateString, shiftCalendarDate } from './diary-request';

export type MarkerState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ok'; days: readonly string[] };

export function shiftCalendarMonth(date: string, delta: number): string {
  const target = new Date(`${date}T12:00:00Z`);
  const day = target.getUTCDate();
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + delta);
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}

export function moveCalendarFocus(date: string, key: string, today: string): string | null {
  const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  const days: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday };
  const next = key === 'PageUp' ? shiftCalendarMonth(date, -1) : key === 'PageDown' ? shiftCalendarMonth(date, 1) : key in days ? shiftCalendarDate(date, days[key] ?? 0) : null;
  return next === null ? null : next < '2020-01-01' ? '2020-01-01' : next > today ? today : next;
}

export function parsePhotoDays(body: unknown, month: string, today: string): readonly string[] | null {
  if (!body || typeof body !== 'object' || !('data' in body)) return null;
  const data = body.data;
  if (!data || typeof data !== 'object' || !('month' in data) || data.month !== month || !('days' in data) || !Array.isArray(data.days) || data.days.length > 31) return null;
  const days: string[] = [];
  for (const day of data.days) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day.slice(0, 7) !== month || day > today || day < '2020-01-01') return null;
    const parsed = new Date(`${day}T12:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day || days.includes(day)) return null;
    days.push(day);
  }
  return days;
}

export function createPhotoMonthLoader(fetcher: typeof fetch = fetch) {
  let generation = 0;
  let active: AbortController | undefined;
  const cancel = (): void => { generation++; active?.abort(); active = undefined; };
  const load = async (month: string, update: (state: MarkerState) => void): Promise<void> => {
    cancel();
    const attempt = generation, controller = new AbortController();
    active = controller;
    const current = () => generation === attempt && !controller.signal.aborted;
    update({ kind: 'loading' });
    try {
      const response = await fetcher(`/api/v1/diary/photo-days?month=${encodeURIComponent(month)}`, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
      if (!current()) return;
      const body: unknown = response.ok ? await response.json() : null;
      if (!current()) return;
      const days = parsePhotoDays(body, month, moscowDateString(new Date()));
      update(days === null ? { kind: 'error' } : { kind: 'ok', days });
    } catch { if (current()) update({ kind: 'error' }); }
    finally { if (active === controller) active = undefined; }
  };
  return { load, cancel };
}
