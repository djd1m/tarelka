'use client';

import { useRef, useState } from 'react';
import { createPartner } from './cabinet-request';
import { OwnerDialog } from './owner-dialog';
import styles from './owner-partners.module.css';

export function AddPartner({ onCreated }: {
  readonly onCreated: (code: string, id: string) => Promise<void>;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const draft = useRef<{ displayName: string; contact: string; requestId: string } | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (sending.current) return;
    const data = new FormData(event.currentTarget);
    const displayName = String(data.get('displayName') ?? '').trim();
    const contact = String(data.get('contact') ?? '').trim();
    if (!displayName || !contact) {
      setError('Заполните имя и контакт.');
      return;
    }
    if (!globalThis.crypto?.randomUUID) {
      setError('Для создания партнёра откройте кабинет в современном браузере по HTTPS.');
      return;
    }
    // Не меняем идентификатор при повторной отправке после потери ответа.
    if (draft.current?.displayName !== displayName || draft.current.contact !== contact) {
      draft.current = { displayName, contact, requestId: crypto.randomUUID() };
    }
    sending.current = true;
    setPending(true);
    setError('');
    try {
      const outcome = await createPartner(draft.current);
      if (outcome.kind === 'rejected') {
        setError(outcome.message);
        return;
      }
      draft.current = null;
      setOpen(false);
      await onCreated(outcome.code, outcome.partnerId);
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  return <>
    <button className={styles.add} type="button" aria-label="Добавить партнёра" aria-haspopup="dialog"
      disabled={pending} onClick={() => { setError(''); setOpen(true); }}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
        <path d="M5 12h14M12 5v14" />
      </svg>
      <span>Добавить<span className={styles.long}> партнёра</span></span>
    </button>
    {open && <OwnerDialog title="Новый партнёр" busy={pending} onClose={() => setOpen(false)}>
      <form className={styles.form} onSubmit={(event) => void submit(event)} autoComplete="off">
        <label>Имя блогера
          <input id="partner-name" name="displayName" required maxLength={100} disabled={pending} placeholder="Иван Петров" />
        </label>
        <label>Почта или Telegram
          <input id="partner-contact" name="contact" required maxLength={100} disabled={pending}
            placeholder="name@example.com или @username" autoCapitalize="none" spellCheck={false} aria-describedby="contact-hint" />
        </label>
        <p id="contact-hint" className={styles.hint}>Только для связи. Вы сами отправите партнёру личное приглашение для привязки аккаунта.</p>
        <p className={styles.callout}>Комиссия партнёра — <strong>50 %</strong>. Уникальный код создадим автоматически.</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <button className={styles.primary} type="submit" disabled={pending}>{pending ? 'Добавляем…' : 'Добавить партнёра'}</button>
      </form>
    </OwnerDialog>}
  </>;
}
