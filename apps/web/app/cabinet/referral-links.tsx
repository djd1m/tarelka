'use client';
import { useRef, useState } from 'react';
import type { Earnings } from './cabinet-request';

export function ReferralLinks({ links }: { readonly links: Earnings['referral_links'] }): React.JSX.Element {
  const [message, setMessage] = useState('');
  const manual = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const copy = async (url: string): Promise<void> => {
    setMessage('');
    try { await navigator.clipboard.writeText(url); setMessage('Ссылка скопирована'); }
    catch {
      manual.current.get(url)?.focus();
      manual.current.get(url)?.select();
      setMessage('Не удалось скопировать. Выделите адрес и скопируйте вручную.');
    }
  };
  return <section aria-label="Ваша ссылка">
    <h3>Ваша ссылка для подписчиков</h3>
    {links.length === 0 ? <p>Партнёрский код пока не создан. Обратитесь к владельцу приложения.</p> : links.map((link) => <div key={link.code} className="card">
      <label htmlFor={`referral-${link.code}`}>Ссылка · {link.code}</label>
      <textarea id={`referral-${link.code}`} readOnly rows={2} style={{ width: '100%', boxSizing: 'border-box' }}
        value={link.referral_url} ref={(el) => { if (el) manual.current.set(link.referral_url, el); else manual.current.delete(link.referral_url); }}
        onFocus={(event) => event.currentTarget.select()} />
      <p>{link.status === 'active' ? 'Ссылка активна' : 'Ссылка заблокирована. Новые применения недоступны; обратитесь к владельцу.'}</p>
      {link.status === 'active' ? <button type="button" className="btn btn--ghost" onClick={() => void copy(link.referral_url)}>Копировать ссылку</button> : null}
    </div>)}
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
