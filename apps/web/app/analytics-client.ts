export type ClientAnalyticsEvent = 'pro_view' | 'lenta_open' | 'lenta_cart_open';

/** Fixed, content-free payload; an analytics failure never blocks the user's action. */
export function recordClientEvent(event: ClientAnalyticsEvent, scanId?: string): void {
  void (async () => {
    const body = JSON.stringify({ event, ...(scanId === undefined ? {} : { scan_id: scanId }) });
    const send = () => fetch('/api/v1/analytics/events', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' }, body });
    const response = await send();
    if (response.status === 401 && event === 'pro_view') {
      const session = await fetch('/api/v1/auth/device', { method: 'POST', credentials: 'same-origin' });
      if (session.ok) await send();
    }
  })().catch(() => undefined);
}
