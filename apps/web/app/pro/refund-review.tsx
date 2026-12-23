'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { watchAccountRefresh } from '../auth/account-refresh';
import { BillingUiError, billingMessage, formatMoney, loadRefundReviews, resolutionInput, submitRefundResolution, type RefundResolutionInput, type RefundReviewRow } from './payment-request';
import styles from './refund-review.module.css';

function reviewReason(code: string | null): string {
  return code === 'amount_mismatch' ? 'Сумма требует проверки. Решение не отменяет это ограничение.'
    : code === 'fee_missing' ? 'Комиссия магазина ещё не подтверждена.' : 'Сверьте возврат с подтверждающими данными магазина.';
}
function moneyInput(minor: number): string { return `${Math.floor(minor / 100)},${String(minor % 100).padStart(2, '0')}`; }
function refundSummary(row: RefundReviewRow) {
  return `${row.refund_state === 'partial' ? 'Частичный' : 'Полный'} возврат · ${formatMoney(row.refunded_minor)} из ${formatMoney(row.gross_minor)}`;
}

function RefundReviewForm({ row, onSaved, onRefresh, onLock, lockedElsewhere }: { readonly row: RefundReviewRow; readonly onSaved: (version: string) => void; readonly onRefresh: () => void; readonly onLock: (value: boolean) => boolean; readonly lockedElsewhere: boolean }) {
  const [action, setAction] = useState<'preserve' | 'set_end'>('preserve'), [end, setEnd] = useState('');
  const [target, setTarget] = useState(moneyInput(row.current_clawback_minor)), [evidence, setEvidence] = useState('');
  const [pending, setPending] = useState(false), [error, setError] = useState<string | null>(null), [needsRefresh, setNeedsRefresh] = useState(false), [retrying, setRetrying] = useState(false);
  const active = useRef(true), inFlight = useRef(false), controller = useRef<AbortController | null>(null), request = useRef<RefundResolutionInput | null>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; controller.current?.abort(); }; }, []);
  const submit = async () => {
    if (inFlight.current || needsRefresh) return;
    try {
      let newEnd: string | null = null;
      if (action === 'set_end') {
        const parsed = new Date(end); if (!end || !Number.isFinite(parsed.getTime())) throw new BillingUiError(422, 'invalid_resolution'); newEnd = parsed.toISOString();
      }
      const input = request.current ?? resolutionInput(row, { action, newEnd, target, evidence }, crypto.randomUUID());
      if (!onLock(true)) return;
      request.current = input; inFlight.current = true; setPending(true); setError(null); setRetrying(true);
      const abort = new AbortController(); controller.current = abort;
      try {
        await submitRefundResolution(row.payment_id, input, abort.signal);
        if (active.current && !abort.signal.aborted) { request.current = null; onLock(false); onSaved(input.expected_refund_version); }
      } catch (reason) {
        if (!active.current || abort.signal.aborted) return;
        if (reason instanceof BillingUiError && reason.status >= 400 && reason.status < 500) {
          request.current = null; onLock(false); setRetrying(false);
          if (reason.status === 409 || [401, 403, 404].includes(reason.status)) setNeedsRefresh(true);
        }
        setError(billingMessage(reason));
      } finally { if (active.current) { inFlight.current = false; setPending(false); } }
    } catch (reason) { setError(billingMessage(reason)); }
  };
  const frozen = pending || retrying || needsRefresh || lockedElsewhere;
  return <article className={styles.reviewCard} aria-label={`${row.refund_state === 'partial' ? 'Частичный' : 'Полный'} возврат`}>
    <h3>{refundSummary(row)}</h3>
    <dl className={styles.facts}>
      <div><dt>Начислено партнёру</dt><dd>{formatMoney(row.original_accrual_minor)}</dd></div>
      <div><dt>Скорректировано</dt><dd>{formatMoney(row.current_clawback_minor)}</dd></div>
      <div><dt>Доступ по оплате</dt><dd>{row.fulfillment_state === 'granted' ? 'Предоставлен' : row.fulfillment_state === 'blocked' ? 'Заблокирован' : 'Не предоставлен'}</dd></div>
      {row.expected_end && <div><dt>Доступ до</dt><dd>{new Date(row.expected_end).toLocaleString('ru-RU', {
        timeZone: 'Europe/Moscow', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      })} МСК</dd></div>}
    </dl>
    <p className={styles.secondary}>{reviewReason(row.review_reason)} Спорная часть комиссии удерживается до решения.</p>
    <form className={styles.form} onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className={styles.fields}>
        <label>Доступ
          <select aria-label="Решение по доступу" value={action} onChange={event => setAction(event.target.value as 'preserve' | 'set_end')} disabled={frozen}>
            <option value="preserve">{row.fulfillment_state === 'unfulfilled' ? row.refund_state === 'partial' ? 'Предоставить доступ по этой оплате' : 'Оставить без нового доступа' : 'Сохранить текущие права'}</option>
            <option value="set_end" disabled={row.fulfillment_state !== 'granted' || !row.expected_end}>Изменить срок доступа</option>
          </select>
        </label>
        <label>Корректировка, ₽<input aria-label="Итоговая корректировка комиссии, ₽" inputMode="decimal" value={target} onChange={event => setTarget(event.target.value)} disabled={frozen} required /></label>
        <label>Код документа<input aria-label="Код подтверждающего документа" value={evidence} onChange={event => setEvidence(event.target.value)} maxLength={128} placeholder="CASE-1042" disabled={frozen} required /></label>
        {action === 'set_end' && <label>Новый срок, по времени устройства<input type="datetime-local" value={end} onChange={event => setEnd(event.target.value)} disabled={frozen} required /></label>}
      </div>
      {action === 'preserve' && row.fulfillment_state === 'unfulfilled' && row.refund_state === 'partial' && <p className={styles.secondary}>После проверки этой частичной оплаты Pro будет предоставлен по её условиям. Повторного списания денег нет.</p>}
      <p className={styles.secondary}>Итоговая корректировка комиссии от {formatMoney(row.current_clawback_minor)} до {formatMoney(row.original_accrual_minor)}. Запишется только разница с уже учтённым.</p>
      <p className={styles.secondary}>В коде документа допустимы латинские буквы, цифры и знаки . _ : -. Без ссылок и персональных данных.</p>
      {retrying && <p className={styles.secondary}>Результат сохранения пока не подтверждён. Повторится то же решение. Уже учтённая корректировка не дублируется.</p>}
      <div className={styles.decision}>
        <button className={styles.button} type="submit" disabled={pending || needsRefresh || lockedElsewhere}>{pending ? 'Сохраняем…' : retrying ? 'Повторить то же решение' : 'Зафиксировать решение'}</button>
        <p className={styles.secondary}>Меняются права доступа и комиссия. Возврат денег оформляется отдельно.</p>
      </div>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      {needsRefresh ? <button className={styles.secondaryButton} type="button" onClick={onRefresh}>Обновить данные возврата</button> : null}
    </form>
  </article>;
}

/** Root mounts only in the owner pane; every request still rechecks actual server authority. */
export function RefundReviewPanel({ active: enabled = true, collapsible = false, onResolved, onCountChange }: {
  readonly active?: boolean;
  readonly collapsible?: boolean;
  readonly onResolved?: () => Promise<void>;
  readonly onCountChange?: (n: number | null) => void;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'hidden'>('loading');
  const [rows, setRows] = useState<readonly RefundReviewRow[]>([]), [cursor, setCursor] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null), [locked, setLocked] = useState(false);
  const alive = useRef(false), epoch = useRef(0), controller = useRef<AbortController | null>(null), recoveryLock = useRef(false);
  const lockOwner = useRef<string | null>(null);
  const onLock = useCallback((payment: string, value: boolean): boolean => {
    if (value && lockOwner.current !== null && lockOwner.current !== payment) return false;
    if (!value && lockOwner.current !== payment) return false;
    lockOwner.current = value ? payment : null; recoveryLock.current = value; setLocked(value); return true;
  }, []);
  const invalidate = useCallback(() => { epoch.current++; controller.current?.abort(); setRows([]); setCursor(null); setState('loading'); setNotice(null); lockOwner.current = null; recoveryLock.current = false; setLocked(false); }, []);
  const read = useCallback(async (next: string | null = null) => {
    if (!enabled) return;
    const request = ++epoch.current; controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    if (!next) { setRows([]); setState('loading'); }
    try {
      const page = await loadRefundReviews(next, abort.signal);
      if (alive.current && request === epoch.current && !abort.signal.aborted) {
        setRows(previous => next ? [...previous.filter(old => !page.entries.some(newer => newer.payment_id === old.payment_id)), ...page.entries] : page.entries);
        setCursor(page.next_cursor); setState('ready');
      }
    } catch (error) { if (alive.current && request === epoch.current && !abort.signal.aborted) { setRows([]); setState(error instanceof BillingUiError && error.status === 404 ? 'hidden' : 'error'); } }
  }, [enabled]);
  const refresh = useCallback(async () => { if (!recoveryLock.current) await read(); }, [read]);
  useEffect(() => {
    alive.current = true; if (enabled) void read();
    const stop = watchAccountRefresh(refresh, invalidate);
    return () => { alive.current = false; epoch.current++; controller.current?.abort(); stop(); };
  }, [enabled, read, refresh, invalidate]);
  useEffect(() => {
    onCountChange?.(enabled && state === 'ready' && !cursor ? rows.length : null);
  }, [enabled, state, cursor, rows.length, onCountChange]);

  useEffect(() => {
    if (!enabled || !collapsible) return;
    const reveal = () => {
      if (panel.current && window.location.hash === '#returns') {
        panel.current.open = true;
        panel.current.scrollIntoView({ block: 'start' });
      }
    };
    reveal();
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, [enabled, collapsible]);

  if (!enabled || state === 'hidden') return null;
  const summary = state === 'loading' ? 'Проверяем возвраты…'
    : state === 'error' ? 'Не удалось получить возвраты'
    : !rows.length ? 'Возвратов, ожидающих решения, нет.'
    : rows.length === 1 && !cursor ? refundSummary(rows[0]!) : 'Выберите возврат для проверки';
  return <details ref={panel} id="returns" open={!collapsible} className={styles.owner} aria-label="Разбор возвратов">
    <summary className={styles.header}>
      <span className={styles.icon} aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M9 5 3 11l6 6M3 11h11a7 7 0 0 1 7 7v1" /></svg>
      </span>
      <span>
        <span className={styles.title}>Разбор возвратов {state === 'ready' && rows.length > 0 && <span className={styles.badge}>{rows.length}{cursor && '+'}</span>}</span>
        <span className={styles.subheading} data-preview={state === 'ready' && rows.length > 0} role={state === 'error' ? 'alert' : 'status'}>{summary}</span>
      </span>
      <span className={styles.expand} aria-hidden="true">
        <span>Проверить</span>
        <svg viewBox="0 0 24 24"><path d="m5 9 7 7 7-7" /></svg>
      </span>
    </summary>
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    {state === 'ready' ? rows.map(row => <RefundReviewForm key={`${row.payment_id}:${row.refund_version}`} row={row} lockedElsewhere={locked && lockOwner.current !== row.payment_id} onLock={value => onLock(row.payment_id, value)} onRefresh={() => { onLock(row.payment_id, false); void read(); }} onSaved={version => {
      setRows(previous => previous.filter(current => current.payment_id !== row.payment_id || current.refund_version !== version));
      setNotice('Решение зафиксировано.');
      void read();
      void onResolved?.().catch(() => {
        if (alive.current) setNotice('Решение зафиксировано. Обновите сводку перед выплатой.');
      });
    }} />) : null}
    <div className={styles.actions}>
      <button type="button" className={styles.secondaryButton} disabled={locked} onClick={() => void read()}>Обновить список</button>
      {state === 'ready' && cursor && <button type="button" className={styles.secondaryButton} disabled={locked} onClick={() => void read(cursor)}>Ещё возвраты</button>}
    </div>
  </details>;
}
