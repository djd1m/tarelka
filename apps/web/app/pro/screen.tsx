'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CheckoutResult } from '@n4/db';
import { watchAccountRefresh } from '../auth/account-refresh';
import { recordClientEvent } from '../analytics-client';
import { LegalLinks } from '../legal/legal-links';
import { PromoCode } from './promo-code';
import { BillingUiError, billingMessage, browserCheckoutKeyStore, formatMoney, loadBillingContext, normalizeReceiptEmail, submitCheckout } from './payment-request';
import { PaymentModeNote, PurchaseStatus } from './payment-status';
import styles from './payment.module.css';

export interface ProScreenProps {
  readonly priceMinor: number; readonly scanLimitFree: number; readonly scanLimitPro: number;
  readonly status?: 'none' | 'active' | 'past_due' | 'canceled' | 'expired'; readonly paymentsMode?: 'fake' | 'live';
}
export const formatPrice = formatMoney;
function attempts(limit: number): string {
  const plural = new Intl.PluralRules('ru-RU').select(limit);
  return `${limit} ${plural === 'one' ? 'попытка' : plural === 'few' ? 'попытки' : 'попыток'} распознавания`;
}
type Context = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; value: Awaited<ReturnType<typeof loadBillingContext>> };

export function ProScreen({ priceMinor, scanLimitFree, scanLimitPro, paymentsMode }: ProScreenProps) {
  useEffect(() => { recordClientEvent('pro_view'); }, []);
  const [context, setContext] = useState<Context>({ kind: 'loading' });
  const [email, setEmail] = useState(''), [confirmed, setConfirmed] = useState(false), [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null), [result, setResult] = useState<CheckoutResult | null>(null), [resuming, setResuming] = useState(false);
  const active = useRef(false), epoch = useRef(0), controller = useRef<AbortController | null>(null), mutation = useRef(false);
  const keys = useRef<ReturnType<typeof browserCheckoutKeyStore> | null>(null);
  const attempt = useRef<{ key: string; email: string } | null>(null);
  const clearPrivateView = useCallback(() => {
    epoch.current++; controller.current?.abort(); setContext({ kind: 'loading' }); setEmail(''); setConfirmed(false); setResult(null); setError(null); setPending(false); mutation.current = false; attempt.current = null;
  }, []);
  const refresh = useCallback(async () => {
    if (mutation.current) return;
    const request = ++epoch.current; controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    setContext({ kind: 'loading' }); setResult(null); setEmail(''); setConfirmed(false);
    try { const value = await loadBillingContext(abort.signal); if (active.current && request === epoch.current && !abort.signal.aborted) setContext({ kind: 'ready', value }); }
    catch { if (active.current && request === epoch.current && !abort.signal.aborted) setContext({ kind: 'error' }); }
  }, []);
  useEffect(() => {
    active.current = true; keys.current = browserCheckoutKeyStore(); setResuming(Boolean(keys.current.peek())); void refresh();
    const stop = watchAccountRefresh(refresh, () => { keys.current?.clear(); setResuming(false); clearPrivateView(); });
    return () => { active.current = false; epoch.current++; controller.current?.abort(); stop(); };
  }, [refresh, clearPrivateView]);

  const submit = async () => {
    if (mutation.current || context.kind !== 'ready' || !context.value.actor.authenticated || context.value.actor.resetRequired || context.value.subscription?.paid_access) return;
    try {
      const normalized = normalizeReceiptEmail(email); if (!confirmed) throw new BillingUiError(422, 'receipt_confirmation_required');
      const current = attempt.current ?? { key: keys.current!.get(), email: normalized };
      if (current.email !== normalized) throw new BillingUiError(409, 'idempotency_conflict');
      attempt.current = current; mutation.current = true; setPending(true); setError(null); setResuming(true);
      const request = ++epoch.current; controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
      try {
        const value = await submitCheckout({ ...current, confirmed }, abort.signal);
        if (!active.current || request !== epoch.current || abort.signal.aborted) return;
        if (value.payment_state === 'pending') { window.location.assign(value.redirect_url); return; }
        setResult(value);
        if (value.payment_state === 'paid' || value.payment_state === 'canceled') { keys.current?.clear(); attempt.current = null; setResuming(false); }
      } catch (reason) { if (active.current && request === epoch.current && !abort.signal.aborted) setError(billingMessage(reason)); }
      finally { if (active.current && request === epoch.current) { mutation.current = false; setPending(false); } }
    } catch (reason) { setError(billingMessage(reason)); }
  };
  const view = context.kind === 'ready' ? context.value : null;
  const mode = view?.subscription?.mode ?? (paymentsMode === 'fake' ? 'fake' : null);
  const paid = view?.subscription?.paid_access === true;
  const blocked = pending || context.kind !== 'ready' || !view?.actor.authenticated || view.actor.resetRequired || paid;
  const displayPrice = view?.subscription?.price_minor ?? priceMinor;
  return <main className={styles.screen} aria-label="подписка Pro">
    <nav className={styles.nav} aria-label="разделы"><a href="/">К камере</a><a href="/settings">Настройки</a></nav>
    <div className={styles.card}>
      <h1>{paid ? 'Подписка действует' : 'Тарелка Pro'}</h1>
      {!paid ? <p className={styles.price}>{formatPrice(displayPrice)} в месяц</p> : null}
      <p>Pro: {attempts(scanLimitPro)} в сутки.</p>
      {paid && view?.subscription?.current_period_end ? <p>Оплачено до {new Date(view.subscription.current_period_end).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })}.</p> : null}
      <p className={styles.secondary}>Без подписки продукт продолжает работать: бесплатный пакет — {attempts(scanLimitFree)} за всё время. Этот пакет не обновляется.</p>
      <details className={styles.details}><summary>Как учитываются снимки</summary><p className={styles.secondary}>Дневной лимит Pro обновляется в 00:00 по Москве.</p><p className={styles.secondary}>Принятое в обработку фото учитывается и при ошибке или отказе распознавания. Повторная обработка и автоматическое уточнение могут расходовать дополнительные попытки.</p></details>
      <p>Для продления потребуется новая оплата. Автоматических списаний нет.</p>
      <p className={styles.secondary}>Отменить можно в любой момент — порядок отказа и возврата средств описан в публичной оферте.</p>
      <LegalLinks newTab />
      {mode ? <PaymentModeNote mode={mode} /> : null}
      {context.kind === 'loading' ? <p role="status">Проверяем аккаунт и режим оплаты…</p> : null}
      {context.kind === 'error' ? <div><p role="alert">Не удалось проверить подписку. Оплата пока недоступна.</p><button className={styles.secondaryButton} onClick={() => void refresh()}>Повторить проверку</button></div> : null}
      {view && (!view.actor.authenticated || view.actor.resetRequired) ? <p><a className={styles.link} href="/settings">{view.actor.resetRequired ? 'Продолжить через настройки' : 'Войти для оплаты'}</a></p> : null}
      {result ? <><PurchaseStatus value={result} /><div className={styles.actions}><a className={styles.secondaryButton} href={`/pro/return?intent=${encodeURIComponent(result.intent_id)}`}>Проверить эту оплату</a><a className={styles.secondaryButton} href="/support">Поддержка</a></div></> : null}
      {!paid && (!result || result.payment_state === 'unconfirmed') ? <form className={styles.form} onSubmit={event => { event.preventDefault(); void submit(); }}>
        {resuming ? <p className={styles.secondary}>Повторяем ту же попытку оплаты. Укажите прежнюю почту для чека и подтвердите адрес.</p> : null}
        <label className={styles.field}>Почта для чека<input type="email" autoComplete="email" inputMode="email" maxLength={254} value={email} onChange={event => { setEmail(event.target.value); setConfirmed(false); }} disabled={blocked} required /></label>
        <label className={styles.check}><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={blocked} /><span>Подтверждаю адрес {email ? <strong>{email}</strong> : 'для чека'}. Это контакт для оплаты, он не меняет вход в аккаунт.</span></label>
        <button type="submit" className={styles.button} disabled={blocked || !confirmed || !email}>{pending ? 'Проверяем оплату…' : resuming ? 'Повторить ту же попытку' : mode === 'fake' ? 'Проверить оплату — демо' : mode === 'test' ? 'Проверить тестовую оплату' : `Оформить за ${formatPrice(displayPrice)}`}</button>
      </form> : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {!paid ? <PromoCode /> : null}
    </div>
  </main>;
}
