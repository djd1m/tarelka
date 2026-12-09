import { describe, expect, it, vi } from 'vitest';
import { createDiaryDayLoader, type DiaryDayState } from '../../apps/web/app/diary/load-day';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((accept, refuse) => { resolve = accept; reject = refuse; });
  return { promise, resolve, reject };
}
function response(date: string, kcal: number): Response {
  return Response.json({ data: { date, entries: [], totals: { kcal, protein: 0, fat: 0, carb: 0 }, by_meal: {}, streak: { days: 0, frozen_days: [] } } });
}

describe('diary selected-date loading', () => {
  it('a delayed empty previous day cannot replace the selected populated day even if fetch ignores abort', async () => {
    const old = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>().mockReturnValueOnce(old.promise).mockResolvedValueOnce(response('2026-12-02', 500));
    const loader = createDiaryDayLoader(fetcher);
    const states: DiaryDayState[] = [];
    const earlier = loader.load('2026-12-03', (state) => states.push(state));
    await loader.load('2026-12-02', (state) => states.push(state));
    old.resolve(response('2026-12-03', 0));
    await earlier;
    expect(states.filter((state) => state.kind === 'ok')).toEqual([expect.objectContaining({ day: expect.objectContaining({ date: '2026-12-02', totals: expect.objectContaining({ kcal: 500 }) }) })]);
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });

  it('an obsolete 401 does not create a replacement device session', async () => {
    const old = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>().mockReturnValueOnce(old.promise).mockResolvedValueOnce(response('2026-12-02', 500));
    const loader = createDiaryDayLoader(fetcher);
    const earlier = loader.load('2026-12-03', () => undefined);
    await loader.load('2026-12-02', () => undefined);
    old.resolve(new Response(null, { status: 401 }));
    await earlier;
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/api/v1/diary?date=2026-12-03', '/api/v1/diary?date=2026-12-02']);
  });

  it('a response already parsing when the date changes cannot publish stale data', async () => {
    const body = deferred<unknown>();
    const started = deferred<void>();
    const old = response('2026-12-03', 0);
    vi.spyOn(old, 'json').mockImplementation(() => { started.resolve(); return body.promise; });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(old).mockResolvedValueOnce(response('2026-12-02', 500));
    const loader = createDiaryDayLoader(fetcher);
    const states: DiaryDayState[] = [];
    const earlier = loader.load('2026-12-03', (state) => states.push(state));
    await started.promise;
    await loader.load('2026-12-02', (state) => states.push(state));
    body.resolve(await response('2026-12-03', 0).json());
    await earlier;
    expect(states.filter((state) => state.kind === 'ok')).toHaveLength(1);
    expect(states.at(-1)).toMatchObject({ kind: 'ok', day: { date: '2026-12-02' } });
  });

  it('cancelling on unmount suppresses late errors, while current network failures remain visible', async () => {
    const pending = deferred<Response>();
    const fetcher = vi.fn<typeof fetch>().mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('offline'));
    const loader = createDiaryDayLoader(fetcher);
    const states: DiaryDayState[] = [];
    const loading = loader.load('2026-12-03', (state) => states.push(state));
    loader.cancel(); pending.reject(new Error('aborted')); await loading;
    expect(states).toEqual([{ kind: 'loading' }]);
    await loader.load('2026-12-02', (state) => states.push(state));
    expect(states.at(-1)).toMatchObject({ kind: 'error', message: expect.stringContaining('Нет соединения') });
  });

  it('a current missing session is restored and the same date retried exactly once', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(Response.json({ data: {} })).mockResolvedValueOnce(response('2026-12-02', 500));
    const loader = createDiaryDayLoader(fetcher);
    const states: DiaryDayState[] = [];
    await loader.load('2026-12-02', (state) => states.push(state));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/api/v1/diary?date=2026-12-02', '/api/v1/auth/device', '/api/v1/diary?date=2026-12-02']);
    expect(fetcher.mock.calls.every(([, options]) => options?.credentials === 'same-origin')).toBe(true);
    expect(new Set(fetcher.mock.calls.map(([, options]) => options?.signal)).size).toBe(1);
    expect(states.at(-1)).toMatchObject({ kind: 'ok', day: { date: '2026-12-02' } });
  });
});
