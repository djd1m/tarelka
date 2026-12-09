// Ephemeral invalidation only: no identity, token or marker data is stored or broadcast.
export const AUTH_STATE_CHANGED_EVENT = 'n4-auth-state-changed';
const CHANNEL = 'n4-auth-state-changed';

export function notifyAuthStateChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(AUTH_STATE_CHANGED_EVENT));
  if (typeof BroadcastChannel !== 'undefined') {
    let channel: BroadcastChannel | undefined;
    try { channel = new BroadcastChannel(CHANNEL); channel.postMessage(null); }
    catch { /* Optional cross-tab transport can be blocked in a WebView. */ }
    finally { try { channel?.close(); } catch { /* Local invalidation already ran. */ } }
  }
}

export function subscribeAuthStateChanges(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(AUTH_STATE_CHANGED_EVENT, listener);
  let channel: BroadcastChannel | undefined;
  try { if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(CHANNEL); }
  catch { /* Local events and calendar return/reopen invalidation remain available. */ }
  // Receiving invalidates locally; it never broadcasts again.
  if (channel) channel.onmessage = listener;
  return () => { window.removeEventListener(AUTH_STATE_CHANGED_EVENT, listener); try { channel?.close(); } catch { /* Optional transport cleanup. */ } };
}
