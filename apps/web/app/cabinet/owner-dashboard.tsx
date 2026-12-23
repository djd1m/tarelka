'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { RefundReviewPanel } from '../pro/refund-review';
import { ServiceAnalyticsPanel } from './service-analytics';
import { OwnerPartners } from './owner-partners';
import { OwnerPayout } from './owner-payout';
import { money } from './owner-money';
import { type OwnerOverview } from './cabinet-request';
import styles from './owner.module.css';

const icons = {
  shield: 'M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5z M8 12l3 3 5-6',
  wallet: 'M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12a2 2 0 0 0 2 2h15z M20 12h-5v4h5',
  chart: 'M4 19V5M4 19h16M8 14l4-5 3 2 5-6',
  card: 'M3 5h18v14H3z M3 9h18M6 15h4',
  users: 'M15 20v-1a6 6 0 0 0-12 0v1M9 11a4 4 0 1 1 0-8 4 4 0 1 1 0 8M16 4a3 3 0 0 1 0 6M17 14q4 1 4 6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
};
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>;
}

const navigation = [
  ['overview', 'Сводка'], ['partners', 'Партнёры'], ['payout', 'Выплаты'],
  ['returns', 'Возвраты'], ['analytics', 'Аналитика'],
] as const;

function OwnerHeader({ count }: { count: number | null }) {
  const [active, setActive] = useState('overview');
  useEffect(() => {
    const followHash = () => setActive(location.hash.slice(1) || 'overview');
    followHash();
    window.addEventListener('hashchange', followHash);
    return () => window.removeEventListener('hashchange', followHash);
  }, []);
  return (
    <header className={styles.bar}>
      <div className={styles.wrap}>
        <a className={styles.brand} href="/" aria-label="Тарелка · к съёмке">Тарелка</a>
        <nav className={styles.nav} aria-label="Кабинет">
          {navigation.map(([id, name]) => (
            <a key={id} href={'#' + id} aria-current={active === id ? 'location' : undefined}
              onClick={() => {
                if (id === 'returns') document.querySelector<HTMLDetailsElement>('#returns')?.setAttribute('open', '');
              }}>
              {name}{id === 'returns' && count !== null && count > 0 && <span>{count}</span>}
            </a>
          ))}
        </nav>
        <span className={styles.role}><Icon name="shield" />Владелец</span>
      </div>
    </header>
  );
}

function Summary({ overview }: { overview: OwnerOverview }) {
  const subs = overview.subscriptions;
  const data = [
    ['wallet', 'Выручка нетто', money(overview.revenue_net_minor), 'После комиссии'],
    ['chart', 'Выручка', money(overview.revenue_gross_minor), 'До комиссии'],
    ['card', 'Платежи', String(overview.payments_count), overview.needs_review_count + ' на ручной проверке'],
    ['users', 'Активные Pro', String(subs.active ?? 0),
      [(subs.canceled ?? 0) + ' отменено', (subs.expired ?? 0) + ' истекло',
        ...(subs.past_due ? [subs.past_due + ' просрочено'] : [])].join(' · ')],
  ] as const;
  return (
    <dl className={styles.kpis} aria-label="Сводка за всё время">
      {data.map(([icon, name, value, note]) => (
        <div key={icon} title={icon === 'users' ? 'Подписки в статусе «Активна». При отмене доступ может действовать до конца оплаченного срока.' : undefined}>
          <dt><Icon name={icon} />{name}</dt>
          <dd className={value.length > 10 ? styles.longNumber : undefined}>{value}</dd>
          <dd>{note}</dd>
        </div>
      ))}
    </dl>
  );
}

interface Props {
  readonly overview: OwnerOverview;
  readonly reload: () => Promise<void>;
  readonly demo: boolean;
  readonly children: ReactNode;
}

export function OwnerDashboard({ overview, reload, demo, children }: Props) {
  // Keep the recipient stable when a successful payout changes the leaderboard order.
  const [selected, setSelected] = useState(() => overview.partners.find(p => (p.payable_minor ?? 0) > 0)?.partner_id
    ?? overview.partners[0]?.partner_id ?? '');
  const [refundCount, setRefundCount] = useState<number | null>(null);
  const partner = overview.partners.find(p => p.partner_id === selected);
  const payout = useRef<HTMLSelectElement>(null);
  const choose = (partnerId: string) => {
    setSelected(partnerId);
    requestAnimationFrame(() => {
      document.getElementById('payout')?.scrollIntoView({ block: 'center' });
      payout.current?.focus({ preventScroll: true });
    });
  };
  const date = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Moscow' }).format(new Date());
  return (
    <div className={styles.owner}>
      <OwnerHeader count={refundCount} />
      <main className={styles.wrap}>
        <div id="overview" className={styles.heading}>
          <h1>Кабинет владельца</h1>
          <span>За всё время · {date}{demo ? ' · деморежим оплаты' : ' · включая тестовые оплаты'}</span>
        </div>
        <Summary overview={overview} />
        <div className={styles.columns}>
          <OwnerPartners partners={overview.partners} reload={reload} onPayout={choose}>
            <div className={styles.exports}>
              <a href="/api/v1/admin/export/commissions" download><Icon name="download" />Движения</a>
              <a href="/api/v1/admin/export/payout-register" download title="Суммы на дату ближайшей выплаты"><Icon name="download" />Реестр на дату выплаты</a>
            </div>
          </OwnerPartners>
          <OwnerPayout key={partner?.partner_id ?? 'empty'} partner={partner} partners={overview.partners}
            onSelect={setSelected} reload={reload} recipientRef={payout} />
        </div>
        <RefundReviewPanel collapsible onCountChange={setRefundCount} onResolved={reload} />
        <ServiceAnalyticsPanel />
        <div className={styles.extra}>{children}</div>
        <nav className={styles.back} aria-label="В приложение">
          <a href="/">← К съёмке</a><a href="/settings">Настройки</a>
        </nav>
      </main>
    </div>
  );
}
