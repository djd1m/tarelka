'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { OwnedPaymentIntentStatus } from '@n4/db';
import { watchAccountRefresh } from '../../auth/account-refresh';
import { BillingUiError, billingMessage, browserCheckoutKeyStore, intentId, MAX_POLL_ATTEMPTS, parseOwnedStatus, pollOwnedStatus, POLL_INTERVAL_MS, terminalPurchase } from '../payment-request';
import { PurchaseStatus } from '../payment-status';
import styles from '../payment.module.css';

export { MAX_POLL_ATTEMPTS, POLL_INTERVAL_MS };
export type ReturnState = { readonly kind: 'waiting'; readonly attempts: number } | { readonly kind: 'confirmed'; readonly value: OwnedPaymentIntentStatus } | { readonly kind: 'unconfirmed'; readonly reason: string };
/** Global subscription labels and return URL flags cannot prove this purchase. */
export function decideFromSnapshot(snapshot: unknown, attempts: number): ReturnState {
  try {
    const row = snapshot && typeof snapshot === 'object' && 'intent_id' in snapshot ? snapshot : null;
    if (row && typeof row.intent_id === 'string') {
      const value = parseOwnedStatus(row, row.intent_id); if (terminalPurchase(value)) return { kind: 'confirmed', value };
    }
  } catch { /* Invalid evidence stays unconfirmed. */ }
  return attempts >= MAX_POLL_ATTEMPTS ? { kind: 'unconfirmed', reason: 'Результат оплаты пока не подтверждён. Это не значит, что оплата не прошла. Проверьте эту попытку позже или обратитесь в поддержку.' } : { kind: 'waiting', attempts };
}
export function ReturnScreen() {
  const [state, setState] = useState<ReturnState>({ kind: 'waiting', attempts: 0 });
  const active = useRef(false), epoch = useRef(0), controller = useRef<AbortController | null>(null);
  const invalidate = useCallback(() => { epoch.current++; controller.current?.abort(); browserCheckoutKeyStore().clear(); setState({ kind: 'waiting', attempts: 0 }); }, []);
  const refresh = useCallback(async () => {
    const request = ++epoch.current; controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    setState({ kind: 'waiting', attempts: 0 });
    try {
      const ids = new URL(window.location.href).searchParams.getAll('intent'); if (ids.length !== 1) throw new BillingUiError(422, 'invalid_intent');
      const id = intentId(ids[0]);
      const outcome = await pollOwnedStatus(id, { signal: abort.signal, onStatus: value => {
        if (!active.current || request !== epoch.current || abort.signal.aborted) return;
        setState(terminalPurchase(value) ? { kind: 'confirmed', value } : { kind: 'waiting', attempts: 1 });
        if (value.payment_state === 'paid' || value.payment_state === 'canceled') browserCheckoutKeyStore().clear();
      } });
      if (active.current && request === epoch.current && !abort.signal.aborted && outcome === 'unconfirmed') setState(decideFromSnapshot({}, MAX_POLL_ATTEMPTS));
    } catch (error) {
      if (active.current && request === epoch.current && !abort.signal.aborted) setState({ kind: 'unconfirmed', reason: error instanceof BillingUiError && error.status === 404 ? 'Эта оплата недоступна в текущем аккаунте. Проверьте вход или обратитесь в поддержку.' : error instanceof BillingUiError && error.code === 'invalid_intent' ? 'В ссылке нет корректного номера оплаты. Откройте сохранённую ссылку магазина или обратитесь в поддержку.' : billingMessage(error) });
    }
  }, []);
  useEffect(() => { active.current = true; void refresh(); const stop = watchAccountRefresh(refresh, invalidate); return () => { active.current = false; epoch.current++; controller.current?.abort(); stop(); }; }, [refresh, invalidate]);
  return <main className={styles.screen} aria-label="результат оплаты"><nav className={styles.nav}><a href="/">К камере</a><a href="/settings">Настройки</a></nav><div className={styles.card}>
    <h1>Результат оплаты</h1>
    {state.kind === 'waiting' ? <p role="status">Проверяем эту оплату. Подтверждение может прийти не сразу.</p> : null}
    {state.kind === 'confirmed' ? <PurchaseStatus value={state.value} /> : null}
    {state.kind === 'unconfirmed' ? <p role="alert">{state.reason}</p> : null}
    <div className={styles.actions}><a className={styles.secondaryButton} href="/">К съёмке</a><a className={styles.secondaryButton} href="/support">Поддержка</a></div>
    {state.kind === 'unconfirmed' ? <button className={styles.secondaryButton} type="button" onClick={() => void refresh()}>Проверить эту оплату ещё раз</button> : null}
  </div></main>;
}
