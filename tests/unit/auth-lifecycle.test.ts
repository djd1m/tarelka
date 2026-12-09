import { afterEach, describe, expect, it, vi } from 'vitest';
import { notifyAuthStateChanged, subscribeAuthStateChanges } from '../../apps/web/app/auth/auth-lifecycle';
import { logout, submitCredentials, LOGIN_URL } from '../../apps/web/app/auth/auth-request';

afterEach(() => vi.unstubAllGlobals());

describe('ephemeral auth invalidation', () => {
  it.each(['constructor', 'postMessage'])('keeps auth requests and local invalidation working when BroadcastChannel %s throws', async (failure) => {
    vi.stubGlobal('window', new EventTarget());
    const closed = vi.fn();
    vi.stubGlobal('BroadcastChannel', class {
      constructor() { if (failure === 'constructor') throw new Error('blocked'); }
      postMessage() { throw new Error('blocked'); }
      close = closed;
    });
    const listener = vi.fn(), stop = subscribeAuthStateChanges(listener);
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: { email: 'fixture@example.test' } }), { status: 200 }));
    vi.stubGlobal('fetch', fetcher);
    expect(await submitCredentials(LOGIN_URL, 'fixture@example.test', 'fixture-password')).toMatchObject({ kind: 'ok' });
    await logout();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalledTimes(4);
    stop(); notifyAuthStateChanged();
    expect(listener).toHaveBeenCalledTimes(4);
    if (failure === 'postMessage') expect(closed).toHaveBeenCalled();
  });

  it('receives a remote invalidation without rebroadcasting and cleans up subscriptions', () => {
    vi.stubGlobal('window', new EventTarget());
    let remote: (() => void) | null = null;
    const sent = vi.fn(), closed = vi.fn();
    vi.stubGlobal('BroadcastChannel', class {
      set onmessage(value: () => void) { remote = value; }
      postMessage = sent;
      close = closed;
    });
    const listener = vi.fn(), stop = subscribeAuthStateChanges(listener);
    (remote as (() => void) | null)?.();
    expect(listener).toHaveBeenCalledTimes(1); expect(sent).not.toHaveBeenCalled();
    stop(); expect(closed).toHaveBeenCalledTimes(1);
  });
});
