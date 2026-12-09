import { describe, expect, it, vi } from 'vitest';
import { photoMonthBounds } from '../../apps/api/src/diary/get-photo-days';
import { createPhotoMonthLoader, moveCalendarFocus, parsePhotoDays, shiftCalendarMonth, type MarkerState } from '../../apps/web/app/diary/month-request';

const reply = (month: string, days: string[]) => new Response(JSON.stringify({ data: { month, days } }));
function deferred() { let resolve!: (response: Response) => void; let reject!: (error: Error) => void; const promise = new Promise<Response>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

describe('calendar photo markers', () => {
  it('bounds Moscow leap months, year rollover and the current-day cutoff', () => {
    expect(photoMonthBounds('2024-02', new Date('2024-03-01T00:00Z'))).toEqual({ month: '2024-02', start: '2024-01-31T21:00:00.000Z', end: '2024-02-29T21:00:00.000Z' });
    expect(photoMonthBounds('2026-12', new Date('2026-12-09T21:00Z'))?.end).toBe('2026-12-10T21:00:00.000Z');
    expect(photoMonthBounds('2025-12', new Date('2026-01-01T00:00Z'))?.end).toBe('2025-12-31T21:00:00.000Z');
    for (const bad of [undefined, '', ['2024-02', '2024-03'], '2019-12', '2027-01', '2026-13', '2026-00', '2026-2', "2024-02' OR 1=1--"]) expect(photoMonthBounds(bad, new Date('2026-12-09T00:00Z'))).toBeNull();
  });
  it('moves Monday/Sunday, clamps short months and respects the selection boundaries', () => {
    expect(moveCalendarFocus('2024-02-29', 'Home', '2026-12-09')).toBe('2024-02-26');
    expect(moveCalendarFocus('2024-02-29', 'End', '2026-12-09')).toBe('2024-03-03');
    expect(shiftCalendarMonth('2024-03-31', -1)).toBe('2024-02-29');
    expect(shiftCalendarMonth('2025-12-31', 1)).toBe('2026-01-31');
    expect(moveCalendarFocus('2020-01-01', 'PageUp', '2026-12-09')).toBe('2020-01-01');
    expect(moveCalendarFocus('2026-12-09', 'ArrowDown', '2026-12-09')).toBe('2026-12-09');
    expect(moveCalendarFocus('2024-02-29', 'Enter', '2026-12-09')).toBeNull();
  });
  it('rejects malformed, foreign-month, duplicate and impossible dates instead of fabricating empty data', () => {
    for (const data of [{}, { month: '2024-03', days: [] }, { month: '2024-02', days: ['2024-02-30'] }, { month: '2024-02', days: ['2024-02-02', '2024-02-02'] }, { month: '2024-02', days: [5] }]) expect(parsePhotoDays({ data }, '2024-02', '2024-02-29')).toBeNull();
    expect(parsePhotoDays({ data: { month: '2024-02', days: [] } }, '2024-02', '2024-02-29')).toEqual([]);
  });
  it.each(['success', 'error'])('keeps the newest month when an aborted old %s completes', async (outcome) => {
    const old = deferred(), current = deferred();
    const fetcher = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
    const loader = createPhotoMonthLoader(fetcher), states: MarkerState[] = [];
    const a = loader.load('2024-01', (state) => states.push(state));
    const b = loader.load('2024-02', (state) => states.push(state));
    expect(fetcher.mock.calls[0]?.[1].signal.aborted).toBe(true);
    current.resolve(reply('2024-02', ['2024-02-02'])); await b;
    if (outcome === 'success') old.resolve(reply('2024-01', ['2024-01-01'])); else old.reject(new Error('late'));
    await a; expect(states.at(-1)).toEqual({ kind: 'ok', days: ['2024-02-02'] });
    expect(states.filter((state) => state.kind === 'ok')).toHaveLength(1);
  });
  it('cancels a same-month old owner on close/auth change and distinguishes retryable error from empty', async () => {
    const old = deferred();
    const fetcher = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValueOnce(new Response('{}', { status: 503 })).mockResolvedValueOnce(reply('2024-02', []));
    const loader = createPhotoMonthLoader(fetcher), states: MarkerState[] = [];
    const a = loader.load('2024-02', (state) => states.push(state)); loader.cancel();
    await loader.load('2024-02', (state) => states.push(state)); expect(states.at(-1)).toEqual({ kind: 'error' });
    await loader.load('2024-02', (state) => states.push(state));
    old.resolve(reply('2024-02', ['2024-02-01'])); await a;
    expect(states.at(-1)).toEqual({ kind: 'ok', days: [] });
    expect(fetcher.mock.calls[1]?.[1]).toMatchObject({ cache: 'no-store', credentials: 'same-origin' });
  });
});
