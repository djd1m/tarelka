import { afterEach, describe, expect, it, vi } from 'vitest';
import { cabinetLabel, createSettingsAccountLoader, credentialSuccessMessage, logoutSettingsAccount, readSettingsAccount, requestPrivacyAction } from '../../apps/web/app/settings/settings-request.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => vi.unstubAllGlobals());

describe('settings authoritative account reads — SC03 / SC17', () => {
  it('distinguishes confirmed guest and real account roles without inventing fields', async () => {
    const request = vi.fn().mockResolvedValueOnce(json({ data: { authenticated: false } })).mockResolvedValueOnce(json({ data: { authenticated: true, email: null, owner: true, partner: false } }));
    vi.stubGlobal('fetch', request);
    expect((await readSettingsAccount()).authenticated).toBe(false);
    expect(await readSettingsAccount()).toMatchObject({ authenticated: true, email: null, owner: true, partner: false });
    expect(request.mock.calls[0]?.[0]).toBe('/api/v1/auth/me');
    expect(request.mock.calls[0]?.[1]).toMatchObject({ credentials: 'same-origin', cache: 'no-store' });
  });

  it.each([null, {}, { data: {} }, { data: { authenticated: 'false' } }, { data: { authenticated: false, owner: 'true' } }, { data: { authenticated: true, email: {} } }, { data: { authenticated: true, tier: 3 } }, { data: { authenticated: true, partner: 1 } }, { data: { authenticated: true, telegram_linked: [] } }])('rejects invalid account envelope %j instead of declaring guest', async (body) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(body)));
    await expect(readSettingsAccount()).rejects.toThrow();
  });

  it('rejects failed HTTP even with a guest-shaped envelope, malformed JSON, and network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ data: { authenticated: false } }, 503)).mockResolvedValueOnce(new Response('<html>unavailable</html>')).mockRejectedValueOnce(new TypeError('network')));
    for (let i = 0; i < 3; i++) await expect(readSettingsAccount()).rejects.toThrow();
  });

  it('passes the caller abort signal so superseded account reads can be cancelled', async () => {
    const request = vi.fn().mockResolvedValue(json({ data: { authenticated: false } })); vi.stubGlobal('fetch', request);
    const controller = new AbortController(); await readSettingsAccount(controller.signal);
    expect(request.mock.calls[0]?.[1].signal).toBe(controller.signal);
  });

  it('distinguishes an inactive bound session from usable anonymous state and rejects forged recovery flags', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ data: { authenticated: false, session_reset_required: true } }))
      .mockResolvedValueOnce(json({ data: { authenticated: false } }))
      .mockResolvedValueOnce(json({ data: { authenticated: false, session_reset_required: 'false' } })));
    expect(await readSettingsAccount()).toEqual({ authenticated: false, session_reset_required: true });
    expect((await readSettingsAccount()).session_reset_required).toBeUndefined();
    await expect(readSettingsAccount()).rejects.toThrow();
  });
});

describe('one role-aware cabinet path — SC02', () => {
  it.each([
    [undefined, 'Партнёрская программа'],
    [{ authenticated: false, owner: true }, 'Партнёрская программа'],
    [{ authenticated: true }, 'Партнёрская программа'],
    [{ authenticated: true, partner: true }, 'Партнёрский кабинет'],
    [{ authenticated: true, owner: true }, 'Кабинет'],
    [{ authenticated: true, owner: true, partner: true }, 'Кабинет'],
  ] as const)('uses server flags conservatively for %j', (me, label) => { expect(cabinetLabel(me)).toBe(label); });
});

describe('explicit credential outcome adapter — SC05 / SC20', () => {
  it('keeps migration and registration success separate from rejection', () => {
    expect(credentialSuccessMessage({ kind: 'ok', email: 'account@example.test', diaryMigrated: 2 }, 'login')).toContain('2');
    expect(credentialSuccessMessage({ kind: 'ok', email: 'account@example.test', diaryMigrated: 0 }, 'register')).toBeNull();
    expect(credentialSuccessMessage({ kind: 'verification_required', email: 'account@example.test' }, 'register')).toBeNull();
    expect(credentialSuccessMessage({ kind: 'rejected', message: 'check' }, 'register')).toBeNull();
  });
});

describe('checked device logout — SC09', () => {
  it('preserves endpoint/session and rejects HTTP or network failure', async () => {
    const request = vi.fn().mockResolvedValueOnce(json({ data: { logged_out: true } })).mockResolvedValueOnce(json({}, 503)).mockRejectedValueOnce(new TypeError('network'));
    vi.stubGlobal('fetch', request);
    await expect(logoutSettingsAccount()).resolves.toBeUndefined();
    expect(request.mock.calls[0]).toEqual(['/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' }]);
    await expect(logoutSettingsAccount()).rejects.toThrow();
    await expect(logoutSettingsAccount()).rejects.toThrow();
  });
});

describe('confirmed privacy contract — SC12 / SC13 / SC17', () => {
  it.each(['withdraw_consent', 'erase_all'] as const)('sends only confirmed scope %s without foreign account identity', async (scope) => {
    const request = vi.fn().mockResolvedValue(json({ data: { accepted: true } })); vi.stubGlobal('fetch', request);
    expect(await requestPrivacyAction(scope)).toEqual({ kind: 'accepted' });
    const [url, options] = request.mock.calls[0] ?? [];
    expect(url).toBe('/api/v1/account'); expect(options).toMatchObject({ method: 'DELETE', credentials: 'same-origin' });
    expect(JSON.parse(options.body)).toEqual({ confirm: true, scope });
  });

  it('distinguishes unauthorized, already running, invalid confirmation, malformed success, server and network failure', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json({ error: { code: 'erasure_already_running' } }, 409))
      .mockResolvedValueOnce(json({}, 422))
      .mockResolvedValueOnce(json({ data: {} }))
      .mockResolvedValueOnce(json({}, 503))
      .mockRejectedValueOnce(new TypeError('network')));
    expect((await requestPrivacyAction('erase_all')).kind).toBe('unauthenticated');
    expect((await requestPrivacyAction('erase_all')).kind).toBe('already_erasing');
    for (let i = 0; i < 4; i++) expect((await requestPrivacyAction('erase_all')).kind).toBe('error');
  });
});


describe('account read ownership — SC04', () => {
  it('keeps the newer account when an older transport completes after abort', async () => {
    let releaseA: (response: Response) => void = () => undefined;
    const request = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { releaseA = resolve; }))
      .mockResolvedValueOnce(json({ data: { authenticated: false } }));
    vi.stubGlobal('fetch', request);
    const changed = vi.fn(); const reader = createSettingsAccountLoader(changed);
    const first = reader.refresh(); await reader.refresh();
    releaseA(json({ data: { authenticated: true, owner: true } })); await first;
    expect(changed.mock.calls.map(([state]) => state)).toEqual([
      { kind: 'loading' }, { kind: 'loading' }, expect.objectContaining({ kind: 'ready', me: expect.objectContaining({ authenticated: false }) }),
    ]);
    expect(request.mock.calls[0]?.[1].signal.aborted).toBe(true);
  });

  it('does not report a stale error after the screen invalidates its pending read', async () => {
    let rejectRead: (error: Error) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Promise<Response>((_, reject) => { rejectRead = reject; })));
    const changed = vi.fn(); const reader = createSettingsAccountLoader(changed);
    const pending = reader.refresh(); reader.invalidate(); rejectRead(new Error('late network failure')); await pending;
    expect(changed.mock.calls.map(([state]) => state.kind)).toEqual(['loading']);
  });
});
