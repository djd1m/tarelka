import type { DbPool } from '@n4/db';
import { moscowDay } from '../quota/keys.js';

export function photoMonthBounds(raw: unknown, now: Date = new Date()): { month: string; start: string; end: string } | null {
  const today = moscowDay(now);
  if (typeof raw !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(raw) || raw < '2020-01' || raw > today.slice(0, 7)) return null;
  const year = Number(raw.slice(0, 4)), month = Number(raw.slice(5, 7));
  // Moscow has a fixed UTC+3 offset throughout the supported 2020..present range.
  const start = new Date(Date.UTC(year, month - 1, 1, -3));
  const monthEnd = new Date(Date.UTC(year, month, 1, -3));
  const tomorrow = new Date(`${today}T00:00:00+03:00`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return { month: raw, start: start.toISOString(), end: new Date(Math.min(monthEnd.getTime(), tomorrow.getTime())).toISOString() };
}

export type PhotoDaysResult =
  | { outcome: 'unauthenticated' | 'inactive' | 'invalid_month' }
  | { outcome: 'ok'; month: string; days: string[] };

// Session binding, account status and recognition data are read in ONE statement snapshot.
// A previously resolved account/device pair cannot broaden access after logout or a switch.
export const SELECT_PHOTO_DAYS = `
  SELECT ds.account_id, a.status AS account_status, marks.days
  FROM device_session ds
  LEFT JOIN account a ON a.id = ds.account_id
  LEFT JOIN LATERAL (
    SELECT array_agg(DISTINCT to_char(r.created_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD')
      ORDER BY to_char(r.created_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD')) AS days
    FROM recognition r
    WHERE r.status = 'done' AND r.photo_id IS NOT NULL
      AND r.created_at >= $2::timestamptz AND r.created_at < $3::timestamptz
      AND ((ds.account_id IS NOT NULL AND a.status = 'active' AND r.account_id = ds.account_id)
        OR (ds.account_id IS NULL AND r.account_id IS NULL AND r.device_session_id = ds.id))
  ) marks ON true
  WHERE ds.cookie_token_hash = $1
`;

export async function getPhotoDays(pool: DbPool, tokenHash: string, rawMonth: unknown, now: Date = new Date()): Promise<PhotoDaysResult> {
  const bounds = photoMonthBounds(rawMonth, now);
  const result = await pool.query<{ account_id: string | null; account_status: string | null; days: string[] | null }>(
    SELECT_PHOTO_DAYS, [tokenHash, bounds?.start ?? null, bounds?.end ?? null],
  );
  const row = result.rows[0];
  if (row === undefined) return { outcome: 'unauthenticated' };
  if (row.account_id !== null && row.account_status !== 'active') return { outcome: 'inactive' };
  if (bounds === null) return { outcome: 'invalid_month' };
  return { outcome: 'ok', month: bounds.month, days: row.days ?? [] };
}
