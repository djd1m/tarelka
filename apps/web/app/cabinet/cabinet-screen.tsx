'use client';

// Экран «Кабинет» (продуктовое задание: кабинет партнёра-блогера и кабинет владельца).
// ОДИН адрес `/cabinet` для обоих: что показать — решает сервер по сессии. Партнёр видит
// свои начисления и воронку; владелец — сводку выручки, партнёров и форму выплаты. Кто не
// вошёл — видит кнопку входа; кто вошёл, но не партнёр, — объяснение, как им стать.
//
// Ни одной цифры этот экран не считает сам: суммы приходят в копейках из `api` и только
// форматируются (`cabinet-request.ts`). Кабинет владельца при `404` не упоминается вовсе —
// сервер намеренно не отличает «закрыто» от «нет такого маршрута», и клиент не должен
// подсказывать, что маршрут существует.

import { useCallback, useEffect, useRef, useState } from 'react';
import { subscribeAuthStateChanges } from '../auth/auth-lifecycle';
import { PartnerDashboard } from './partner-dashboard';
import type { HistoryKind, PartnerReport } from './partner-types';
import { OwnerDashboard } from './owner-dashboard';
import {
  ADMIN_OVERVIEW_URL,
  fetchNotifications,
  markNotificationsRead,
  type NotificationItem,
  AUTH_DEVICE_URL,
  EARNINGS_URL,
  parseCabinetResponse,
  type CabinetOutcome,
  type DashboardWindow,
  type Earnings,
  type OwnerOverview,
} from './cabinet-request';

type Loading = { readonly kind: 'loading' };
type PartnerState = Loading | CabinetOutcome<Earnings>;
type ReportState = Loading | CabinetOutcome<PartnerReport>;
type OwnerState = Loading | CabinetOutcome<OwnerOverview>;

async function getWithSession(url: string): Promise<Response> {
  let response = await fetch(url, { credentials: 'same-origin' });
  if (response.status === 401) {
    // Сессии устройства ещё может не быть (прямой переход на /cabinet). Создать и повторить
    // РОВНО один раз — как `capture-upload.ts`. Анонимная сессия всё равно даст 401 на
    // маршрутах кабинета — но это уже «войдите», а не «сессии нет».
    await fetch(AUTH_DEVICE_URL, { method: 'POST', credentials: 'same-origin' });
    response = await fetch(url, { credentials: 'same-origin' });
  }
  return response;
}

function PartnerView({ initial, priceMinor, period, setPeriod }: {
  initial: Earnings; priceMinor: number; period: DashboardWindow; setPeriod: (next: DashboardWindow) => void;
}) {
  const [earnings, setEarnings] = useState(initial);
  const [code, setCode] = useState<string | null>(null);
  const [report, setReport] = useState<ReportState>({ kind: 'loading' });
  const [retry, setRetry] = useState(0);
  const [historyKind, setHistoryKind] = useState<HistoryKind>('all');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const historyRequest = useRef<AbortController | null>(null);
  const actor = initial.actor_key;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ window: period });
    if (code) params.set('code', code);
    void (async () => {
      try {
        const res = await fetch('/api/v1/partner/report?' + params, {
          signal: controller.signal, credentials: 'same-origin', cache: 'no-store',
        });
        const outcome = await parseCabinetResponse<PartnerReport>(res);
        if (controller.signal.aborted) return;
        if (outcome.kind === 'unauthenticated' || outcome.kind === 'not_partner' ||
           (outcome.kind === 'ok' && outcome.data.actor_key !== actor)) {
          window.dispatchEvent(new Event('focus'));
          return;
        }
        if (outcome.kind === 'ok' && (outcome.data.window !== period || outcome.data.code !== code)) {
          setReport({ kind: 'error', message: 'Не удалось проверить фильтры отчёта.' });
          return;
        }
        setReport(outcome);
      } catch {
        if (!controller.signal.aborted) setReport({ kind: 'error', message: 'Не удалось загрузить отчёт.' });
      }
    })();
    return () => controller.abort();
  }, [actor, code, period, retry]);
  useEffect(() => () => historyRequest.current?.abort(), []);

  const loadHistory = async (kind: HistoryKind, cursor?: string) => {
    historyRequest.current?.abort();
    const controller = new AbortController();
    historyRequest.current = controller;
    setHistoryLoading(true);
    setHistoryError('');
    if (kind !== historyKind) {
      setHistoryKind(kind);
      setEarnings(old => ({ ...old, entries: [], next_cursor: null }));
    }
    const params = new URLSearchParams({ limit: '5' });
    if (kind !== 'all') params.set('kind', kind);
    if (cursor) params.set('cursor', cursor);
    try {
      const response = await fetch(EARNINGS_URL + '?' + params, {
        signal: controller.signal, credentials: 'same-origin', cache: 'no-store',
      });
      const outcome = await parseCabinetResponse<Earnings>(response);
      if (controller.signal.aborted) return;
      if (outcome.kind === 'error') { setHistoryError(outcome.message); return; }
      if (outcome.kind !== 'ok' || outcome.data.actor_key !== actor) {
        window.dispatchEvent(new Event('focus'));
        return;
      }
      const next = outcome.data;
      if (code && !next.referral_links.some(link => link.code === code)) setCode(null);
      setEarnings(old => {
        if (!cursor) return next;
        const seen = new Set(old.entries.map(entry => entry.id));
        return { ...next, entries: [...old.entries, ...next.entries.filter(entry => !seen.has(entry.id))] };
      });
    } catch {
      if (!controller.signal.aborted) setHistoryError('Нет соединения. Попробуйте ещё раз.');
    } finally { if (!controller.signal.aborted) setHistoryLoading(false); }
  };
  return <PartnerDashboard earnings={earnings} report={report} window={period} code={code}
    onWindow={next => { if (next !== period) { setReport({ kind: 'loading' }); setPeriod(next); } }}
    onCode={next => { if (next !== code) { setReport({ kind: 'loading' }); setCode(next); } }}
    onRetry={() => { setReport({ kind: 'loading' }); setRetry(n => n + 1); }}
    priceMinor={priceMinor} historyKind={historyKind} historyError={historyError} historyLoading={historyLoading}
    onHistoryKind={next => void loadHistory(next)} onMore={cursor => void loadHistory(historyKind, cursor)}
    onRefresh={() => void loadHistory(historyKind)} />;
}

export function CabinetScreen({ demo, priceMinor }: { readonly demo: boolean; readonly priceMinor: number }): React.JSX.Element {
  const generation = useRef(0);
  const ownerRequest = useRef(0);
  const [showPartner, setShowPartner] = useState(false);
  const [period, setPeriod] = useState<DashboardWindow>('week');
  const [partner, setPartner] = useState<PartnerState>({ kind: 'loading' });
  const [owner, setOwner] = useState<OwnerState>({ kind: 'loading' });
  const [notifications, setNotifications] = useState<readonly NotificationItem[]>([]);

  const loadPartner = useCallback(async () => {
    const version = generation.current;
    try {
      const outcome = await parseCabinetResponse<Earnings>(await getWithSession(EARNINGS_URL + '?limit=5'));
      if (version === generation.current) setPartner(outcome);
    } catch {
      if (version === generation.current) setPartner({ kind: 'error', message: 'Нет соединения. Проверьте сеть.' });
    }
  }, []);

  const loadOwner = useCallback(async (): Promise<void> => {
    const request = ++ownerRequest.current;
    const version = generation.current;
    try {
      const result = await parseCabinetResponse<OwnerOverview>(await getWithSession(ADMIN_OVERVIEW_URL));
      if (version === generation.current && request === ownerRequest.current) setOwner(result);
    } catch {
      if (version === generation.current && request === ownerRequest.current) setOwner({ kind: 'error', message: 'Нет соединения.' });
    }
  }, []);

  useEffect(() => {
    const clear = (): void => {
      generation.current += 1;
      setPartner({ kind: 'loading' }); setOwner({ kind: 'loading' });
      setNotifications([]);
    };
    const refresh = (): void => {
      clear();
      const version = generation.current;
      void (async () => {
        await loadPartner();
        if (version !== generation.current) return;
        await loadOwner();
        const news = await fetchNotifications();
        if (version === generation.current) setNotifications(news);
      })();
    };
    const visibility = (): void => { if (document.visibilityState === 'hidden') clear(); else refresh(); };
    refresh();
    const unsubscribe = subscribeAuthStateChanges(visibility);
    window.addEventListener('blur', clear);
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', visibility);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      unsubscribe();
      generation.current += 1;
      window.removeEventListener('blur', clear); window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', visibility); document.removeEventListener('visibilitychange', visibility);
    };
  }, [loadPartner, loadOwner]);

  const news = notifications.length > 0 ? (
    <section className="card cabinet__news">
      <h2>Новое</h2>
      <ul className="cabinet__entries">
        {notifications.map((item) => (
          <li key={item.id} className="cabinet__entry cabinet__entry--news">
            <span>{item.text}</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="btn btn--ghost btn--tiny"
        onClick={() => {
          // Пометка прочитанными — по ЯВНОМУ действию, а не по факту открытия страницы:
          // человек мог открыть кабинет в фоне и не увидеть уведомления вовсе.
          const version = generation.current;
          void markNotificationsRead().then(() => { if (version === generation.current) setNotifications([]); });
        }}
      >
        прочитано
      </button>
    </section>
  ) : null;
  if (partner.kind === 'ok' && owner.kind === 'loading') {
    return <main className="page"><p role="status">Загружаем кабинет…</p></main>;
  }
  if (partner.kind === 'ok' && (owner.kind !== 'ok' || showPartner)) {
    return <>
      {owner.kind === 'ok' && <button className="btn btn--ghost" onClick={() => setShowPartner(false)}>← Кабинет владельца</button>}
      {news}
      <PartnerView key={partner.data.actor_key} period={period} setPeriod={setPeriod} initial={partner.data} priceMinor={priceMinor} />
    </>;
  }
  const partnerSection = <PartnerSection partner={partner} />;
  if (owner.kind === 'ok') {
    return (
      <OwnerDashboard overview={owner.data} reload={loadOwner} demo={demo}>
        {news}
        {partner.kind === 'ok' && <button className="btn btn--ghost" onClick={() => setShowPartner(true)}>Мой кабинет партнёра</button>}
        {partner.kind === 'error' && partnerSection}
      </OwnerDashboard>
    );
  }
  return (
    <main className="page">
      <h1>Кабинет</h1>
      {partner.kind === 'unauthenticated' ? (
        <section className="card">
          <p>Войдите в аккаунт, чтобы открыть свой кабинет.</p>
          <a className="btn btn--accent btn--wide" href="/settings">Войти в аккаунт</a>
        </section>
      ) : null}
      {news}
      {owner.kind === 'error' ? (
        <section className="card">
          <p role="alert">Не удалось загрузить все разделы кабинета.</p>
          <button type="button" className="btn btn--ghost" onClick={() => void loadOwner()}>Повторить</button>
        </section>
      ) : null}
      {partner.kind === 'not_partner' && owner.kind === 'loading' ? <p role="status">Загружаем кабинет…</p> :
        partner.kind === 'not_partner' && owner.kind === 'error' ? null : partnerSection}
      <a href="/" className="btn btn--ghost btn--wide result__back">← к съёмке</a>
    </main>
  );
}

function PartnerSection({ partner }: { partner: PartnerState }): React.JSX.Element | null {
  if (partner.kind === 'loading') return <p className="muted">Загружаем кабинет…</p>;
  if (partner.kind === 'unauthenticated') return null;
  if (partner.kind === 'error') return <p className="result__notice result__status--error">{partner.message}</p>;
  if (partner.kind === 'closed') return <p className="muted">Кабинет партнёра недоступен.</p>;
  if (partner.kind === 'not_partner') {
    return (
      <section className="card">
        <h2>Кабинет партнёра</h2>
        <p>
          Вы вошли, но партнёрский код на вас пока не выписан. Партнёр получает <strong>50 %</strong> с каждой
          оплаченной подписки по своему коду — бессрочно. Чтобы получить код, напишите владельцу приложения.
        </p>
      </section>
    );
  }

  return null;
}
