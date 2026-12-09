'use client';
import { subscribeAuthStateChanges } from '../auth/auth-lifecycle';

import { useEffect, useRef, useState } from 'react';
import { SettingsDialog } from './settings-dialog';
import { requestPrivacyAction, type AccountState, type PrivacyScope } from './settings-request';
import styles from './settings.module.css';

const COPY: Readonly<Record<PrivacyScope, { readonly title: string; readonly consequence: string; readonly confirm: string }>> = {
  withdraw_consent: { title: 'Отозвать согласие?', consequence: 'Ваши карточки закроются немедленно, дневник останется.', confirm: 'Да, отозвать согласие' },
  erase_all: { title: 'Удалить аккаунт и данные?', consequence: 'Аккаунт и все данные будут стёрты в течение 72 часов. Действие необратимо.', confirm: 'Да, удалить всё' },
};

export function DeleteDataScreen({ account, accountBusy, erasing, onSignIn, onRefresh, onErasing, onBusyChange }: {
  readonly account: AccountState;
  readonly accountBusy: boolean;
  readonly erasing: boolean;
  readonly onSignIn: () => void;
  readonly onRefresh: () => Promise<void>;
  readonly onErasing: () => void;
  readonly onBusyChange: (busy: boolean) => void;
}) {
  const [confirming, setConfirming] = useState<PrivacyScope | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ readonly error: boolean; readonly text: string } | null>(null);
  const inFlight = useRef(false);
  const active = useRef(true);
  const actorGeneration = useRef(0);
  useEffect(() => {
    active.current = true;
    const stop = subscribeAuthStateChanges(() => { actorGeneration.current++; setResult(null); setConfirming(null); });
    return () => { active.current = false; actorGeneration.current++; stop(); };
  }, []);
  const disclosure = useRef<HTMLElement>(null);
  const authenticated = account.kind === 'ready' && account.me.authenticated;
  const confirm = async (scope: PrivacyScope): Promise<void> => {
    if (inFlight.current || !authenticated || accountBusy || erasing) return;
    const actor = actorGeneration.current;
    inFlight.current = true; setConfirming(null); setPending(true); setResult(null); onBusyChange(true);
    try {
      const outcome = await requestPrivacyAction(scope);
      // Closing/navigating cannot cancel a sent DELETE, but its result must not affect a later screen.
      if (!active.current || actor !== actorGeneration.current) return;
      if (outcome.kind === 'accepted') {
        setResult({ error: false, text: scope === 'withdraw_consent' ? 'Согласие отозвано, карточки закрыты. Дневник останется.' : 'Удаление запущено, данные будут стёрты в течение 72 часов.' });
        if (scope === 'erase_all') onErasing();
      } else if (outcome.kind === 'already_erasing') {
        setResult({ error: false, text: 'Удаление уже запущено. Данные будут стёрты в течение 72 часов.' }); onErasing();
      } else {
        setResult({ error: true, text: outcome.message });
        if (outcome.kind === 'unauthenticated') void onRefresh();
      }
    } finally { inFlight.current = false; if (active.current) { setPending(false); onBusyChange(false); } }
  };
  const copy = confirming ? COPY[confirming] : null;
  return <section aria-label="Данные и приватность">
    <details className={styles.privacy}>
      <summary ref={disclosure}><span className={styles.icon} aria-hidden="true">♧</span><span className={styles.rowCopy}><strong>Данные и приватность</strong><small>Согласие и удаление</small></span><span className={styles.chevron} aria-hidden="true">›</span></summary>
      {authenticated && !erasing ? <div className={styles.privacyActions}>
        <button className={styles.row} type="button" disabled={pending || accountBusy} onClick={() => setConfirming('withdraw_consent')}><span className={styles.icon} aria-hidden="true">−</span><span className={styles.rowCopy}><strong>Отозвать согласие</strong><small>Карточки закроются немедленно, дневник останется.</small></span><span aria-hidden="true">›</span></button>
        <button className={`${styles.row} ${styles.dangerText}`} type="button" disabled={pending || accountBusy} onClick={() => setConfirming('erase_all')}><span className={styles.icon} aria-hidden="true">×</span><span className={styles.rowCopy}><strong>Удалить аккаунт и данные</strong><small>Необратимо. Удаление в течение 72 часов.</small></span><span aria-hidden="true">›</span></button>
      </div> : <div className={styles.privacyExplanation}>
        <p>{erasing ? 'Удаление уже запущено. Дополнительные действия с аккаунтом недоступны.' : account.kind !== 'ready' ? 'Сначала нужно проверить вход в аккаунт. Действия с данными пока недоступны.' : 'Отзыв согласия и удаление аккаунта доступны после входа. Удаление данных анонимного дневника здесь недоступно.'}</p>
        {!erasing && account.kind === 'ready' ? <button type="button" className={styles.secondary} disabled={accountBusy} onClick={onSignIn}>Войти в аккаунт</button> : null}
      </div>}
    </details>
    {pending ? <p role="status" className={styles.notice}>Выполняем действие…</p> : null}
    {result ? <p role={result.error ? 'alert' : 'status'} className={result.error ? styles.error : styles.notice}>{result.text}</p> : null}
    <SettingsDialog open={confirming !== null} title={copy?.title ?? 'Подтверждение действия'} onDismiss={() => setConfirming(null)} fallbackFocus={() => disclosure.current}>
      <p>{copy?.consequence}</p>
      <div className={styles.dialogActions}>
        <button data-dialog-initial type="button" className={styles.secondary} onClick={() => setConfirming(null)}>Отмена</button>
        <button type="button" className={styles.danger} onClick={() => { if (confirming) void confirm(confirming); }}>{copy?.confirm}</button>
      </div>
    </SettingsDialog>
  </section>;
}
