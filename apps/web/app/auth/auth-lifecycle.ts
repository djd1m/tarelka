// Ephemeral invalidation only: no identity, token or marker data is stored or broadcast.
export const AUTH_STATE_CHANGED_EVENT = 'n4-auth-state-changed';
const CHANNEL = 'n4-auth-state-changed';

export function notifyAuthStateChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(AUTH_STATE_CHANGED_EVENT));
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage(null);
    channel.close();
  }
}

export function subscribeAuthStateChanges(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(AUTH_STATE_CHANGED_EVENT, listener);
  const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL);
  // Receiving invalidates locally; it never broadcasts again.
  if (channel) channel.onmessage = listener;
  return () => { window.removeEventListener(AUTH_STATE_CHANGED_EVENT, listener); channel?.close(); };
}
