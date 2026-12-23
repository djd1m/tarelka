export interface HistoryPoint { readonly at: string; readonly id: string }
export interface HistoryCursor { readonly v: 1; readonly after: HistoryPoint; readonly anchor: HistoryPoint }
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
function point(raw: unknown): raw is HistoryPoint {
  if (raw === null || typeof raw !== 'object') return false;
  const p = raw as Record<string, unknown>;
  if (Object.keys(p).sort().join() !== 'at,id' || typeof p.at !== 'string' || typeof p.id !== 'string') return false;
  if (!TIME.test(p.at) || p.at.startsWith('0000') || !UUID.test(p.id)) return false;
  const date = new Date(p.at);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === p.at.slice(0, 19);
}
export function encodeHistoryCursor(cursor: HistoryCursor): string {
  const canonical = { v: 1, after: { at: cursor.after.at, id: cursor.after.id }, anchor: { at: cursor.anchor.at, id: cursor.anchor.id } };
  return Buffer.from(JSON.stringify(canonical)).toString('base64url');
}
export function parseHistoryQuery(query: Record<string, unknown>): { limit: number; cursor: HistoryCursor | null; kind?: string } {
  const { kind } = query;
  if (kind !== undefined && kind !== 'accrual' && kind !== 'clawback' && kind !== 'payout') throw new Error('invalid_kind');
  const filter = kind === undefined ? {} : { kind };
  const raw = query.limit ?? '50';
  if (typeof raw !== 'string' || !/^(?:[1-9]\d?|100)$/.test(raw)) throw new Error('invalid_limit');
  if (query.cursor === undefined) return { ...filter, limit: Number(raw), cursor: null };
  if (typeof query.cursor !== 'string' || query.cursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(query.cursor)) throw new Error('invalid_cursor');
  try {
    const decoded = Buffer.from(query.cursor, 'base64url');
    if (decoded.toString('base64url') !== query.cursor) throw new Error();
    const c: unknown = JSON.parse(decoded.toString('utf8'));
    if (c === null || typeof c !== 'object') throw new Error();
    const obj = c as Record<string, unknown>;
    if (Object.keys(obj).sort().join() !== 'after,anchor,v' || obj.v !== 1 || !point(obj.after) || !point(obj.anchor)) throw new Error();
    if (obj.after.at > obj.anchor.at || (obj.after.at === obj.anchor.at && obj.after.id > obj.anchor.id)) throw new Error();
    const cursor: HistoryCursor = { v: 1, after: { at: obj.after.at, id: obj.after.id }, anchor: { at: obj.anchor.at, id: obj.anchor.id } };
    if (JSON.stringify(cursor) !== decoded.toString('utf8')) throw new Error();
    return { ...filter, limit: Number(raw), cursor };
  } catch { throw new Error('invalid_cursor'); }
}
export function safeMinor(raw: string | number): number {
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) throw new Error('unsafe_monetary_total');
  return n;
}
