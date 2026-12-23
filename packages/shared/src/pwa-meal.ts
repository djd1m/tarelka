import type { PwaMealChoice } from './pwa-types.js';

/** Omission of mode is deliberate: old daily schedules keep their original wire format. */
export function parsePwaMeal(value: unknown, timezone: string, now?: number): PwaMealChoice | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const { enabled, time, mode, once_at } = row;
  if (typeof enabled !== 'boolean' || typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const keys = Object.keys(row).sort().join(',');
  if (keys === 'enabled,time') return { enabled, time };
  if (keys === 'enabled,mode,time' && mode === 'weekdays') return { enabled, time, mode };
  if (keys !== 'enabled,mode,once_at,time' || mode !== 'once' || !enabled || typeof once_at !== 'string'
      || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(once_at)) return null;
  const at = Date.parse(once_at);
  if (!Number.isFinite(at) || new Date(at).toISOString().replace('.000Z','Z') !== once_at.replace('.000Z','Z')
    || (now !== undefined && (at <= now || at > now + 36 * 3600000))) return null;
  const wall = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return wall.format(at) === time ? { enabled, time, mode, once_at } : null;
}
