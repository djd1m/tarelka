'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { ADMIN_PAYOUTS_URL, formatRub, parsePayoutResponse, parseRubInput, type OwnerOverview, type OwnerPartnerRow, type PayoutRequest } from './cabinet-request';
import { partnerLabels } from './owner-labels';
import { OwnerDialog } from './owner-dialog';
import { money, payable } from './owner-money';
import styles from './owner.module.css';

interface PayoutProps {
  readonly partners: OwnerOverview['partners'];
  readonly partner: OwnerPartnerRow | undefined;
  readonly recipientRef: RefObject<HTMLSelectElement | null>;
  readonly onSelect: (id: string) => void;
  readonly reload: () => Promise<void>;
}

/** Keyed by partner id. Never carry the previous recipient's amount over to the next partner. */
export function OwnerPayout({ partners, partner, recipientRef, onSelect, reload }: PayoutProps) {
  const [amount, setAmount] = useState('');
  const [draft, setDraft] = useState<PayoutRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState<{text: string; error?: boolean} | null>(null);
  const sending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const limit = partner && payable(partner);
  const minor = parseRubInput(amount);
  const valid = limit !== undefined && minor !== null && minor <= limit;
  const edit = (value: string) => { setAmount(value); setNotice(null); };
  const recipientLabel = partnerLabels(partners);
  const record = async () => {
    if (!draft || sending.current || draft.partner_id !== partner?.partner_id) return;
    if (!uncertain && (!valid || minor !== draft.amount_minor)) return;
    sending.current = true;
    setBusy(true);
    try {
      const response = await fetch(ADMIN_PAYOUTS_URL, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const outcome = await parsePayoutResponse(response);
      if (!mounted.current) return;
      if (outcome.kind === 'rejected' && (response.status >= 500 || response.ok)) {
        setUncertain(true);
        return;
      }
      setDraft(null);
      setUncertain(false);
      if (outcome.kind === 'rejected') {
        setNotice({ error: true, text: response.status === 422 ? 'Проверьте сумму и обновлённый остаток.' : outcome.message });
      } else {
        setAmount('');
        setNotice({ text: outcome.kind === 'duplicate' ? 'Эта выплата уже записана. Повторной записи нет.'
          : 'Выплата записана. Осталось к выплате ' + money(outcome.availableAfterMinor) + '.' });
      }
      await reload();
    } catch {
      // The server might already have recorded this payment. Retry only the original request.
      if (mounted.current) setUncertain(true);
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <section className={styles.payout} id="payout">
      <h2>Выплата партнёру</h2>
      <form className={styles.form} onSubmit={event => {
        event.preventDefault();
        if (!partner || !valid || minor === null || busy || draft) return;
        setDraft({ partner_id: partner.partner_id, amount_minor: minor, payout_key: crypto.randomUUID() });
      }}>
        <label className={styles.recipient}>Получатель
          <select ref={recipientRef} title={partner ? recipientLabel(partner) : undefined} disabled={busy || !partners.length} value={partner?.partner_id ?? ''}
            onChange={event => onSelect(event.target.value)}>
            {!partner && <option value="" disabled>{partners.length ? 'Выберите партнёра' : 'Партнёров пока нет'}</option>}
            {partners.map(p => <option key={p.partner_id} value={p.partner_id}>{recipientLabel(p)}</option>)}
          </select>
          {partner && recipientLabel(partner).length > 24 && <span className={styles.longName}>{recipientLabel(partner)}</span>}
        </label>
        <div className={styles.limit} aria-live="polite">
          К выплате <strong>{money(limit)}</strong>
          {partner && limit === undefined && <span>Уточните остаток, обновив страницу.</span>}
        </div>
        <div className={styles.pair}>
          <label>Сумма
            <span className={styles.amount}>
              <input inputMode="decimal" aria-label="Сумма в рублях" autoComplete="off" placeholder="0,00" maxLength={24}
                disabled={!limit || busy} value={amount} aria-invalid={Boolean(amount && !valid)} onChange={e => edit(e.target.value)} />
              <span aria-hidden="true">₽</span>
            </span>
          </label>
          <button type="button" disabled={!limit || busy} onClick={() => limit && edit(formatRub(limit).replace(' ₽', ''))}>Вся сумма</button>
        </div>
        {amount && !valid && <p className={styles.error} role="alert">
          {minor === null ? 'Введите положительную сумму с точностью до копейки.' : 'Сумма больше доступного остатка.'}
        </p>}
        <p className={styles.note}>Запишите выплату после перевода денег партнёру. Сервис сам деньги не переводит.</p>
        <button type="submit" className={styles.record} disabled={busy || !valid} aria-haspopup="dialog">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><path d="M4 13l5 5L20 6" /></svg>
          Записать выплату
        </button>
        {notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? styles.error : styles.note}>{notice.text}</p>}
      </form>
      {draft && partner && (
        <OwnerDialog title="Проверьте выплату" busy={busy} onClose={() => {
          if (uncertain) setNotice({error: true, text: 'Результат не подтверждён. Сверьте движения перед новой записью.'});
          setDraft(null); setUncertain(false);
          if (uncertain) { setAmount(''); void reload(); }
        }}>
          <div className={styles.confirm}>
            <p className={styles.transfer}><b>{recipientLabel(partner)}</b><b>{formatRub(draft.amount_minor)}</b></p>
            <p>Подтвердите, что уже перевели деньги этому партнёру.</p>
            {uncertain && <p role="alert" className={styles.error}>Нет подтверждения от сервера. Повтор сохранит тот же номер операции.</p>}
            {!uncertain && !valid && <p role="alert" className={styles.error}>Остаток изменился. Проверьте сумму.</p>}
            <button type="button" disabled={busy || (!uncertain && !valid)} onClick={() => void record()}>
              {busy ? 'Записываем…' : uncertain ? 'Повторить ту же запись' : 'Подтвердить запись'}
            </button>
          </div>
        </OwnerDialog>
      )}
    </section>
  );
}
