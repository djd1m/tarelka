'use client';

import { useRef, useState } from 'react';
import { AddPartner } from './add-partner';
import { buildInviteCreateUrl, type OwnerOverview, type OwnerPartnerRow } from './cabinet-request';
import { money, payable, totalPayable } from './owner-money';
import { partnerLabels } from './owner-labels';
import { OwnerDialog } from './owner-dialog';
import styles from './owner-partners.module.css';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/u);
  return [parts[0], parts.length > 1 ? parts.at(-1) : ''].map(part => Array.from(part ?? '')[0]).join('').toUpperCase();
}

function validInvitation(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.origin === window.location.origin && !url.username && !url.password
      && !url.search && !url.hash && /^\/invite\/[A-Za-z0-9_-]{40,50}$/.test(url.pathname);
  } catch { return false; }
}

/** No request on mount. Keep the one-time link only while its dialog is open. */
function Invitation({ partner, onClose }: { partner: OwnerPartnerRow; onClose: () => void }): React.JSX.Element {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const sending = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  const create = async () => {
    if (sending.current || url) return;
    sending.current = true;
    setPending(true);
    setError('');
    try {
      const response = await fetch(buildInviteCreateUrl(partner.partner_id), {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      });
      const body = await response.json().catch(() => null) as { data?: { url?: unknown } } | null;
      if (response.status === 201 && validInvitation(body?.data?.url)) setUrl(body.data.url);
      else if (response.status === 409) setError('Партнёр уже привязал аккаунт. Обновите список.');
      else setError('Не удалось получить ссылку. Проверьте доступ и повторите попытку.');
    } catch {
      setError('Нет соединения. Проверьте сеть и повторите попытку.');
    } finally {
      sending.current = false;
      setPending(false);
    }
  };

  const copy = async () => {
    setError('');
    setCopied(false);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      input.current?.focus();
      input.current?.select();
      setError('Скопируйте выделенную ссылку вручную.');
    }
  };
  return <OwnerDialog title="Приглашение" onClose={onClose} busy={pending}>
    <div className={styles.form}>
      <strong>{partner.display_name}</strong>
      {url && <label>Личная ссылка
        <input ref={input} value={url} readOnly autoComplete="off" spellCheck={false} onFocus={event => event.currentTarget.select()} />
      </label>}
      <p className={styles.note}>Отправьте ссылку только этому партнёру. Она привязывает аккаунт и действует один раз в течение 7 дней.</p>
      {url ? <button className={styles.primary} type="button" onClick={() => void copy()}>Скопировать ссылку</button>
        : <button className={styles.primary} type="button" disabled={pending} onClick={() => void create()}>
          {pending ? 'Создаём…' : 'Создать ссылку'}
        </button>}
      {copied && <p className={styles.success} role="status">Ссылка скопирована</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
  </OwnerDialog>;
}

function ReferralLink({ link }: {
  link: NonNullable<OwnerPartnerRow['referral_links']>[number];
}): React.JSX.Element {
  const [message, setMessage] = useState('');
  const input = useRef<HTMLInputElement>(null);
  if (link.status !== 'active' || !link.referral_url) {
    return <p className={styles.note}>Код <strong>{link.code}</strong> заблокирован</p>;
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.referral_url);
      setMessage('Ссылка скопирована');
    } catch {
      input.current?.focus();
      input.current?.select();
      setMessage('Скопируйте выделенную ссылку вручную.');
    }
  };
  return <div className={styles.referral}>
    <div>
      <strong>Код {link.code}</strong>
      <button type="button" className={styles.invite} onClick={() => void copy()}>Скопировать ссылку</button>
    </div>
    <input aria-label={`Ссылка для подписчиков по коду ${link.code}`} ref={input} value={link.referral_url}
      readOnly spellCheck={false} onFocus={event => event.currentTarget.select()} />
    {message && <p className={styles.note} role="status">{message}</p>}
  </div>;
}

export function OwnerPartners({ partners, reload, onPayout, children }: {
  readonly partners: OwnerOverview['partners'];
  readonly reload: () => Promise<void>;
  readonly onPayout: (partnerId: string) => void;
  readonly children?: React.ReactNode;
}): React.JSX.Element {
  const [active, setActive] = useState<{ id: string; invite: boolean } | null>(null);
  const [created, setCreated] = useState<{id: string; code: string} | null>(null);
  const displayName = partnerLabels(partners);
  const selected = partners.find(row => row.partner_id === active?.id);
  const close = () => setActive(null);
  const afterCreate = async (code: string, id: string) => {
    setCreated({ code, id });
    await reload();
  };

  return <section id="partners" className={styles.box} aria-labelledby="partners-title">
    <div className={styles.head}>
      <h2 id="partners-title">Партнёры <span className={styles.count}>{partners.length}</span></h2>
      <AddPartner onCreated={afterCreate} />
    </div>
    {created && <div className={styles.success} role="status">
      Партнёр добавлен. Код <strong>{created.code}</strong>{' '}
      {partners.some(p => p.partner_id === created.id && p.needs_invite) &&
        <button className={styles.invite} type="button" aria-haspopup="dialog"
          onClick={() => setActive({id: created.id, invite: true})}>Пригласить партнёра</button>}
    </div>}
    {partners.length === 0 ? <p className={styles.empty}>Партнёров пока нет. Добавьте первого, чтобы выдать ему код.</p> :
      <table className={styles.table} aria-label="Партнёры и начисления">
        <thead><tr><th scope="col">Партнёр</th><th scope="col">Баланс</th><th scope="col">На проверке</th><th scope="col">К выплате</th></tr></thead>
        <tbody>
          {partners.map(p => {
            const amount = payable(p);
            const inviteOnly = p.needs_invite && p.balance_minor === 0 && p.held_for_review_minor === 0 && amount === 0;
            return <tr key={p.partner_id} className={inviteOnly ? styles.pending : undefined}>
              <td>
                <button className={styles.person} type="button" aria-haspopup="dialog" onClick={() => setActive({ id: p.partner_id, invite: false })}>
                  <span className={styles.initial} aria-hidden="true">{initials(p.display_name)}</span>
                  <span>{displayName(p)}
                    {p.verified_email ? <small title={p.verified_email}>{p.verified_email}</small>
                      : p.contact ? <small title={p.contact}>Контакт · {p.contact}</small>
                        : p.needs_invite !== undefined && <small>{p.needs_invite ? 'Нет привязки' : 'Аккаунт привязан'}</small>}
                  </span>
                  <span className={styles.arrow} aria-hidden="true">›</span>
                </button>
              </td>
              <td data-label="Баланс">{money(p.balance_minor)}</td>
              <td data-label="На проверке" className={p.held_for_review_minor ? styles.held : undefined}>{money(p.held_for_review_minor)}</td>
              <td data-label="К выплате">
                {!inviteOnly && <span className={styles.paid}>{money(amount)}</span>}
                {p.needs_invite && <button className={styles.invite} type="button" aria-haspopup="dialog"
                  onClick={() => setActive({ id: p.partner_id, invite: true })}>Пригласить</button>}
              </td>
            </tr>;
          })}
        </tbody>
      </table>}
    <div className={styles.total}>К выплате сейчас <strong>{money(totalPayable(partners))}</strong></div>
    {children}
    {selected && (active?.invite && selected.needs_invite ? <Invitation key={selected.partner_id} partner={{...selected,display_name:displayName(selected)}} onClose={close} />
      : <OwnerDialog title="Карточка партнёра" onClose={close}>
        <div className={styles.form}>
          <strong>{displayName(selected)}</strong>
          <dl className={styles.identity}>
            {selected.contact && <div><dt>Контакт</dt><dd>{selected.contact}</dd></div>}
            <div><dt>Подтверждённая почта аккаунта</dt>
              <dd>{selected.verified_email || (selected.needs_invite ? 'Аккаунт не привязан' : 'Нет подтверждённого адреса')}</dd>
            </div>
          </dl>
          {selected.referral_links?.map(link => <ReferralLink key={link.code} link={link} />)}
          <dl className={styles.details}>
            <div><dt>Баланс</dt><dd>{money(selected.balance_minor)}</dd></div>
            <div><dt>К сроку выплаты</dt><dd>{money(selected.available_minor)}</dd></div>
            <div><dt>На проверке</dt><dd>{money(selected.held_for_review_minor)}</dd></div>
            <div><dt>К выплате</dt><dd>{money(payable(selected))}</dd></div>
          </dl>
          <p className={styles.note}>Суммы на проверке исключены из выплаты до разбора возвратов.</p>
          {selected.needs_invite && <button className={styles.invite} type="button"
            onClick={() => setActive({ id: selected.partner_id, invite: true })}>Пригласить</button>}
          {(payable(selected) ?? 0) > 0 && <button className={styles.primary} type="button"
            onClick={() => { close(); onPayout(selected.partner_id); }}>Перейти к выплате</button>}
        </div>
      </OwnerDialog>)}
  </section>;
}
