import type { PwaMealChoice, PwaPreferences } from '@n4/shared';

export function mealFrequency(choice: PwaMealChoice): string {
  if (choice.mode === 'once') return 'Один раз';
  return choice.mode === 'weekdays' ? 'По будням' : 'Каждый день';
}

/** No automatic migration of existing daily subscriptions. New switches default to weekdays. */
export function switchMeal(choice: PwaMealChoice, enabled: boolean, original?: PwaMealChoice): PwaMealChoice {
  if (enabled === choice.enabled) return choice;
  if (!enabled) return { enabled: false, time: choice.time };
  if (original?.mode === 'once') return original;
  if (original?.enabled && !original.mode) return { enabled: true, time: choice.time };
  return { enabled: true, time: choice.time, mode: 'weekdays' };
}

export function scheduleSummary(prefs: PwaPreferences, now = Date.now()): string {
  const { timezone, lunch, dinner, paused_until } = prefs;
  const format = (iso: string) => new Date(iso).toLocaleString('ru-RU', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timezone,
  });
  const zone = timezone === Intl.DateTimeFormat().resolvedOptions().timeZone ? 'по местному времени' : timezone;
  if (paused_until && Date.parse(paused_until) > now) return 'Пауза до ' + format(paused_until) + ' · ' + zone;
  const selected = [lunch, dinner].filter(item => item.enabled);
  if (!selected.length) return 'Напоминания выключены';
  const frequencies = new Set(selected.map(mealFrequency));
  return (frequencies.size === 1 ? mealFrequency(selected[0]!) : 'Своё расписание') + ' · ' + zone;
}

/** Start of the next calendar date in the saved time zone, including a skipped local midnight. */
export function pauseUntilTomorrow(timezone: string, now = Date.now()): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = day.format(now);
  let low = now, high = now + 36 * 3600000;
  while (high - low > 1) {
    const mid = Math.floor((high + low) / 2);
    if (day.format(mid) === today) low = mid;
    else high = mid;
  }
  return new Date(high).toISOString();
}

/** Resolve an edited local minute on the same calendar date. A missing minute is invalid.
 * A repeated minute uses the first instant, matching the server's wall clock policy. */
export function retimeMeal(choice: PwaMealChoice, time: string, timezone: string): PwaMealChoice {
  if (choice.mode !== 'once' || !choice.once_at) return { ...choice, time };
  // Keep the old deadline on invalid/partial input. The validator rejects mismatched local times.
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || time === choice.time) return { ...choice, time };
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const wall = (at: number) => {
    const parts = formatter.formatToParts(at);
    const part = (key: string) => Number(parts.find(p => p.type === key)!.value);
    return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'));
  };
  const day = Math.floor(wall(Date.parse(choice.once_at)) / 86400000) * 86400000;
  const target = day + (Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) * 60000;
  const candidates = [-36, 0, 36].map(offset => {
    const sample = target + offset * 3600000;
    return target - (wall(sample) - sample);
  }).filter(at => wall(at) === target);
  return candidates.length
    ? { ...choice, time, once_at: new Date(Math.min(...candidates)).toISOString() }
    : { ...choice, time };
}
