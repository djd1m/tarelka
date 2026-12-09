import { describe, expect, it } from 'vitest';
import { encodeHistoryCursor, parseHistoryQuery, safeMinor } from '../../../apps/api/src/partner/earnings-cursor.js';
const point = { at: '2026-12-09T01:02:03.123456Z', id: '00000000-0000-4000-8000-000000000001' };
describe('earnings cursor boundary', () => {
  it('AC7 canonical microsecond timestamp roundtrips without actor data', () => {
    const cursor = { v: 1 as const, after: point, anchor: point };
    expect(parseHistoryQuery({ cursor: encodeHistoryCursor(cursor), limit: '100' })).toEqual({ limit: 100, cursor });
    expect(parseHistoryQuery({})).toEqual({ limit: 50, cursor: null });
  });
  it('AC7 rejects hostile shapes dates oversized and repeated inputs', () => {
    for (const raw of [null, [], { v: 1, after: point, anchor: point, partner_id: 'injected' },
      { v: 1, after: { ...point, at: '2026-02-31T01:02:03.123456Z' }, anchor: point },
      { v: 1, after: { ...point, at: '2027-01-01T01:02:03.123456Z' }, anchor: point }]) {
      expect(() => parseHistoryQuery({ cursor: Buffer.from(JSON.stringify(raw)).toString('base64url') })).toThrow('invalid_cursor');
    }
    for (const limit of ['0', '101', ['1', '2'], '1.0', ' 1', 1, '-1', '01']) expect(() => parseHistoryQuery({ limit })).toThrow('invalid_limit');
  });
  it('AC6 refuses unsafe integer totals instead of rounding or zeroing', () => {
    expect(safeMinor('-900')).toBe(-900);
    expect(() => safeMinor('9007199254740993')).toThrow('unsafe_monetary_total');
    expect(() => safeMinor('NaN')).toThrow('unsafe_monetary_total');
  });
});
