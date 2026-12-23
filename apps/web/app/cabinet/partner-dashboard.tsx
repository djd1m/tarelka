'use client';

import { useEffect, useRef, useState } from 'react';
import type { Earnings, EarningsEntry } from './cabinet-request';
import { OwnerDialog as CabinetDialog } from './owner-dialog';
import { money } from './owner-money';
import { PayoutDetailsForm } from './payout-details';
import type { HistoryKind, PartnerDashboardProps, PartnerReport } from './partner-types';
import layout from './owner.module.css';
import styles from './partner-dashboard.module.css';

const icons = {
  coin: 'M3 9a9 9 0 1 0 2-3 M11 17V6h3a3 3 0 1 1 0 6H9m0 2.5h5',
  copy: 'M9 9h12v12H9z M5 15H3V3h12v2',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  down: 'm5 9 7 7 7-7',
  right: 'm9 5 7 7-7 7',
  card: 'M3 5h18v14H3z M3 9h18M6 15h4',
  wallet: 'M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12a2 2 0 0 0 2 2h15z M20 12h-5v4h5',
  chart: 'M4 19V5M4 19h16M8 14l4-5 3 2 5-6',
  users: 'M15 20v-1a6 6 0 0 0-12 0v1M9 11a4 4 0 1 1 0-8 4 4 0 1 1 0 8M16 4a3 3 0 0 1 0 6M17 14q4 1 4 6',
  link: 'M10 14 14 10 M8 10l-3 3a4 4 0 0 0 6 6l3-3M16 14l3-3a4 4 0 0 0-6-6l-3 3',
  calc: 'M5 2h14v20H5z M9 6h6M9 10h.2M12 10h.2M15 10h.2M9 14h.2M12 14h.2M15 14h.2M9 18h6',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3h.01',
  refresh: 'M4 11a8 8 0 0 1 15-3l1 2M20 4v6h-6M20 13a8 8 0 0 1-15 3l-1-2m0 6v-6h6',
};
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[name]} /></svg>;
}

const navigation = [
  ['overview', 'Сводка'], ['traffic', 'Аудитория'], ['links', 'Ссылки'], ['history', 'История'],
] as const;
const periods = [['day', '24 часа'], ['week', '7 дней'], ['all', 'Всё время']] as const;

function date(iso: string, format: 'short' | 'long' | 'entry' | 'updated' = 'short'): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: format === 'long' ? 'long' : 'short', timeZone: 'Europe/Moscow',
    ...(format === 'entry' || format === 'updated' ? { year: 'numeric' } : {}),
    ...(format === 'updated' ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(ms);
}

function Header() {
  const [active, setActive] = useState('overview');
  useEffect(() => {
    const sync = () => setActive(location.hash.slice(1) || 'overview');
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return (
    <header className={layout.bar}>
      <div className={layout.wrap}>
        <a className={layout.brand} href="/" aria-label="Тарелка · к съёмке">Тарелка</a>
        <nav className={layout.nav} aria-label="Кабинет">
          {navigation.map(([id, name]) => (
            <a key={id} href={'#' + id} aria-current={active === id ? 'location' : undefined}>{name}</a>
          ))}
        </nav>
        <span className={layout.role}><Icon name="users" />Партнёр</span>
      </div>
    </header>
  );
}

function PayoutCalculation({ data }: { data: Earnings }) {
  const by = date(data.next_payout_date, 'long');
  const change = data.payable_minor - data.payable_now_minor;
  return (
    <>
      <dl>
        <dt>Начислено за всё время</dt><dd>{money(data.accrued_total_minor)}</dd>
        <dt>Возвраты</dt><dd>{money(data.clawed_back_total_minor)}</dd>
        <dt>Выплачено</dt><dd>{money(-data.paid_out_total_minor)}</dd>
        <dt><b>Баланс</b></dt><dd>{money(data.balance_minor)}</dd>
      </dl>
      <dl className={styles.sep}>
        <dt>Доступно сейчас</dt><dd>{money(data.payable_now_minor)}</dd>
        <dt>Изменение к {by}</dt><dd>{change > 0 ? '+' : ''}{money(change)}</dd>
        <dt>На проверке к {by}</dt><dd>{money(data.held_for_review_minor)}</dd>
      </dl>
      <div className={layout.transfer}>К выплате {by} <b>{money(data.payable_minor)}</b></div>
      <p>Начисления доступны через 14 дней после оплаты. Выплаты проходят 5-го числа.</p>
      {data.deferred_to_following_minor > 0 && <p>{money(data.deferred_to_following_minor)} перейдёт на следующий период.</p>}
      <p className={styles.note}>Суммы на проверке остаются на балансе и не входят в выплату. Итог может измениться до даты перевода.</p>
    </>
  );
}

function Summary({ data }: { data: Earnings }) {
  const [showCalculation, setShowCalculation] = useState(false);
  const items = [
    ['wallet', 'К выплате ' + date(data.next_payout_date), money(data.payable_minor),
      <button key="calc" type="button" onClick={() => setShowCalculation(true)}>Расчёт выплаты <Icon name="right" /></button>],
    ['coin', 'Баланс', money(data.balance_minor), data.held_now_minor > 0
      ? money(data.held_now_minor) + ' на проверке' : money(data.payable_now_minor) + ' доступно'],
    ['chart', 'Заработано', money(data.accrued_total_minor + data.clawed_back_total_minor), 'С учётом возвратов'],
    ['card', 'Выплачено', money(data.paid_out_total_minor), 'За всё время'],
  ] as const;
  return (
    <>
      <dl className={layout.kpis + ' ' + styles.summary} aria-label="Сводка за всё время по всем кодам">
        {items.map(([icon, name, value, note]) => (
          <div key={icon}>
            <dt><Icon name={icon} />{name}</dt>
            <dd className={value.length > 10 ? layout.longNumber : undefined}>{value}</dd>
            <dd>{note}</dd>
          </div>
        ))}
      </dl>
      {showCalculation && (
        <CabinetDialog title="Расчёт выплаты" onClose={() => setShowCalculation(false)}>
          <PayoutCalculation data={data} />
        </CabinetDialog>
      )}
    </>
  );
}

function CountingRules() {
  return (
    <>
      <h3>Пришли с кодом</h3>
      <p>Считаем аккаунт один раз при первой привязке к коду. Повторный визит и вход с другого устройства число не увеличивают.</p>
      <h3>Платили за Pro</h3>
      <p>Разные аккаунты с реальной оплатой за выбранный период. Оплатить могли и те, кто пришёл раньше. Тестовые операции видны только в истории.</p>
      <h3>Продлили Pro</h3>
      <p>Из числа плативших выделяем аккаунты хотя бы с одной повторной оплатой. Несколько продлений одного аккаунта считаем один раз.</p>
      <h3>Действия с кодом</h3>
      <p>Переход учитываем при успешном применении кода из ссылки. Код можно ввести и вручную. Первый скан — первая принятая попытка в сессии. Установки PWA не учитываем. Активация — успешное распознавание с кодом.</p>
      <p className={styles.note}>Действия могут относиться к разным людям. Фильтры отчёта не меняют баланс и историю по всем кодам.</p>
    </>
  );
}

function ratio(n: number, base: number, percent = true): string {
  if (base < 30) return 'Мало данных';
  return (n / base * (percent ? 100 : 1)).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + (percent ? ' %' : '');
}

function Metrics({ data }: { data: PartnerReport }) {
  const actions = [
    ['Принятые переходы', data.referral_visits], ['Первые сканы', data.installs], ['Активации', data.activations],
  ] as const;
  const max = Math.max(...actions.map(([, value]) => value), 1);
  return (
    <>
      <div className={styles.stats}>
        <div><span>Пришли с кодом</span><strong>{data.new_accounts}</strong><small>Разные аккаунты</small></div>
        <div><span>Платили за Pro</span><strong>{data.paying_accounts}</strong><small>Уникальные аккаунты</small></div>
        <div><span>Продлили Pro</span><strong>{data.renewed_accounts}</strong><small>Из числа плативших</small></div>
      </div>
      <div className={styles.income}>
        <span>Начислено<small>Оплат за период · {data.first_payments + data.repeat_payments}</small></span>
        <strong>{money(data.accrued_minor)}</strong>
      </div>
      <small className={styles.note}>
        Первых оплат — {data.first_payments} · Продлений — {data.repeat_payments}.{' '}
        {data.refunds > 0 || data.clawed_back_minor > 0
          ? 'Возвраты отдельно — ' + data.refunds + ' на ' + money(data.clawed_back_minor) + '.'
          : 'Возвратов за период нет.'}
      </small>
      <div className={styles.activities}>
        <h3>Действия с кодом</h3>
        <div>
          {actions.map(([label, count]) => (
            <div className={styles.item} key={label}>
              <span>{label}</span>
              <span className={styles.meter} aria-hidden="true"><i style={{ width: (100 * count / max) + '%' }} /></span>
              <b>{count}</b>
            </div>
          ))}
        </div>
        <details>
          <summary>Другие действия <Icon name="down" /></summary>
          <dl>
            <dt>Просмотры карточек</dt><dd>{data.transitions}</dd>
            <dt>Нажатия «Поделиться»</dt><dd>{data.shares}</dd>
            <dt>Первые сканы / переходы</dt><dd>{ratio(data.installs, data.referral_visits)}</dd>
            <dt>Первые сканы / просмотры карточек</dt><dd>{ratio(data.installs, data.transitions)}</dd>
            <dt>Публикации на активацию</dt><dd>{ratio(data.shares, data.activations, false)}</dd>
          </dl>
          <p className={styles.note}>Сравниваем действия за период, поэтому доля может превышать 100 %. Показываем отношение при 30 и более событиях в знаменателе.</p>
        </details>
      </div>
      <div className={styles.source}>
        <Icon name="help" />
        <span>
          Только реальные оплаты. Новые аккаунты и коды учитываем с запуска отчёта. Атрибуция прошлых событий неполная.{' '}
          {data.unattributed_payments > 0
            ? 'Оплат без привязки к коду — ' + data.unattributed_payments + '. Они видны только по всем кодам.'
            : 'Ранние операции видны по всем кодам.'}
        </span>
      </div>
    </>
  );
}

function Audience({ earnings, report, code, window, onCode, onWindow, onRetry }: PartnerDashboardProps) {
  const [showRules, setShowRules] = useState(false);
  return (
    <section className={styles.box} id="traffic">
      <div className={styles.between + ' ' + styles.reporthead}>
        <h2>Аудитория и оплаты</h2>
        <div className={styles.period} role="group" aria-label="Период отчёта">
          {periods.map(([id, label]) => (
            <button type="button" key={id} onClick={() => onWindow(id)} aria-pressed={id === window}>{label}</button>
          ))}
        </div>
      </div>
      <div className={styles.codefilter}>
        <label className={styles.select}>
          <select aria-label="Код в отчёте" value={code ?? ''} onChange={event => onCode(event.target.value || null)}>
            <option value="">Все коды</option>
            {earnings.referral_links.map(link => <option key={link.code}>{link.code}</option>)}
          </select>
          <Icon name="down" />
        </label>
        <button type="button" className={styles.action} onClick={() => setShowRules(true)}><Icon name="help" />Как считаем</button>
      </div>
      <div aria-live="polite" aria-busy={report.kind === 'loading'}>
        {report.kind === 'ok' ? <Metrics data={report.data} /> : report.kind === 'loading' ? <p>Считаем…</p> : (
          <>
            <p role="alert">{report.kind === 'error' ? report.message : 'Отчёт недоступен.'}</p>
            <button type="button" className={styles.outlined} onClick={onRetry}>Повторить</button>
          </>
        )}
      </div>
      {showRules && <CabinetDialog title="Как считаем" onClose={() => setShowRules(false)}><CountingRules /></CabinetDialog>}
    </section>
  );
}

type Referral = Earnings['referral_links'][number];

function ReferralControls({ link, links, onCode }: {
  link: Referral;
  links: readonly Referral[];
  onCode: PartnerDashboardProps['onCode'];
}) {
  const field = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const active = link.status === 'active';
  const copy = async (codeOnly: boolean) => {
    setMessage('');
    try {
      await navigator.clipboard.writeText(codeOnly ? link.code : link.referral_url);
      setMessage(codeOnly ? 'Код скопирован' : 'Ссылка скопирована');
    } catch {
      const input = field.current;
      if (!input) return;
      input.focus();
      const start = input.value.lastIndexOf(link.code);
      if (codeOnly && start !== -1) input.setSelectionRange(start, start + link.code.length);
      else input.select();
      setMessage(codeOnly ? 'Не удалось скопировать. Скопируйте код вручную.' : 'Не удалось скопировать. Выделите адрес и скопируйте вручную.');
    }
  };
  return (
    <>
      <div className={styles.between}>
        <h2><Icon name="link" />Моя ссылка</h2>
        <span className={active ? styles.good : styles.blocked}>{active ? 'Код активен' : 'Код заблокирован'}</span>
      </div>
      <div className={styles.between + ' ' + styles.linkhead}>
        <label className={styles.select}>
          <select aria-label="Код для публикации" value={link.code} onChange={event => onCode(event.target.value)}>
            {links.map(item => <option key={item.code}>{item.code}</option>)}
          </select>
          <Icon name="down" />
        </label>
        {active && <button className={styles.outlined} type="button" onClick={() => void copy(true)}><Icon name="copy" />Копировать код</button>}
      </div>
      <input aria-label={'Ссылка · ' + link.code} ref={field} readOnly className={styles.linkcopy}
        value={link.referral_url} onFocus={event => event.currentTarget.select()} />
      {active ? (
        <button type="button" className={styles.primary} onClick={() => void copy(false)}><Icon name="link" />Копировать ссылку</button>
      ) : <p className={styles.blocked}>Ссылка заблокирована. Новые применения недоступны. Обратитесь к владельцу.</p>}
      <p role="status" className={styles.feedback}>{message}</p>
    </>
  );
}

function Links({ earnings, code, onCode }: Pick<PartnerDashboardProps, 'earnings' | 'code' | 'onCode'>) {
  const links = earnings.referral_links;
  const link = links.find(item => item.code === code) ?? links.find(item => item.status === 'active') ?? links[0];
  return (
    <section className={styles.box + ' ' + styles.linkbox} id="links">
      {link ? (
        <ReferralControls key={link.code} link={link} links={links} onCode={onCode} />
      ) : (
        <>
          <h2>Моя ссылка</h2>
          <p>Партнёрский код пока не создан. Обратитесь к владельцу приложения.</p>
        </>
      )}
      <small className={styles.note}>
        Ваша доля — <b>{(earnings.commission_rate_bp / 100).toLocaleString('ru-RU')} %</b> с первой оплаты и продлений после комиссии платёжного сервиса.
      </small>
    </section>
  );
}

function Forecast({ priceMinor, rate }: { priceMinor: number; rate: number }) {
  const [quantity, setQuantity] = useState(20);
  if (!Number.isSafeInteger(priceMinor) || priceMinor <= 0 || !Number.isSafeInteger(rate)) return null;
  const amount = money(Math.floor(priceMinor * rate / 10_000) * quantity);
  return (
    <section className={styles.box + ' ' + styles.estimate}>
      <div className={styles.between}>
        <h2><Icon name="calc" />Прогноз</h2>
        <span className={styles.tag}>Пример</span>
      </div>
      <div>
        <div className={styles.predict}>до {amount}</div>
        <small>Возможный доход с будущих оплат</small>
      </div>
      <div>
        <label htmlFor="quantity">Сколько будет оплат?<output htmlFor="quantity">{quantity}</output></label>
        <input type="range" min="1" max="100" step="1" id="quantity" value={quantity}
          onChange={event => setQuantity(event.currentTarget.valueAsNumber)} />
      </div>
      <small className={styles.note}>{quantity} × {money(priceMinor)} × {(rate / 100).toLocaleString('ru-RU')} % = {amount}</small>
      <small className={styles.note}>Максимум по цене Pro до вычета комиссии платёжного сервиса. Возвраты могут уменьшить доход. Прогноз не входит в баланс.</small>
    </section>
  );
}

const operations: Record<HistoryKind, string> = {
  all: 'Все операции', accrual: 'Начисления', clawback: 'Возвраты', payout: 'Выплаты',
};

function HistoryRow({ entry }: { entry: EarningsEntry }) {
  const [icon, label, status] = entry.kind === 'payout' ? ['card', 'Выплата', 'Переведено'] as const
    : entry.kind === 'clawback' ? ['wallet', 'Возврат', 'Учтён'] as const
      : [
          entry.payment_kind === 'repeat' ? 'refresh' : 'coin',
          entry.payment_kind === 'repeat' ? 'Продление' : entry.payment_kind === 'first' ? 'Первая оплата' : 'Начисление',
          'С ' + date(entry.available_at, 'entry'),
        ] as const;
  const positive = entry.amount_minor > 0;
  return (
    <div role="listitem" className={styles.logrow}>
      <span className={styles.desc}><span><Icon name={icon} /></span>{label}{entry.demo ? ' · Демо' : ''}</span>
      <time dateTime={entry.created_at}>{date(entry.created_at, 'entry')}{entry.code && ' · ' + entry.code}</time>
      <span className={styles.status}>{status}</span>
      <b className={positive ? styles.plus : undefined}>{positive && '+'}{money(entry.amount_minor)}</b>
    </div>
  );
}

function History({ earnings, historyKind, onHistoryKind, historyLoading, historyError, onRefresh, onMore }: PartnerDashboardProps) {
  const { entries, next_cursor: cursor } = earnings;
  return (
    <section className={styles.box + ' ' + styles.history} id="history">
      <div className={styles.between + ' ' + styles.logtop}>
        <h2>История выплат и начислений <span>Все коды</span></h2>
        <label className={styles.select}>
          <select aria-label="Тип операции" value={historyKind} disabled={historyLoading}
            onChange={event => onHistoryKind(event.target.value as HistoryKind)}>
            {Object.entries(operations).map(([kind, title]) => <option key={kind} value={kind}>{title}</option>)}
          </select>
          <Icon name="down" />
        </label>
      </div>
      <div className={styles.logrow + ' ' + styles.loghead} aria-hidden="true">
        <span>Операция</span><span>Дата и код</span><span>Доступность</span><span>Сумма</span>
      </div>
      <div role="list" aria-busy={historyLoading}>
        {entries.map(entry => <HistoryRow entry={entry} key={entry.id} />)}
      </div>
      {historyError && <p role="alert">{historyError}</p>}
      {cursor && (
        <button className={styles.outlined} type="button" disabled={historyLoading} onClick={() => onMore(cursor)}>
          {historyLoading ? 'Загружаем…' : 'Показать ещё'}<Icon name="down" />
        </button>
      )}
      <div className={styles.historyActions}>
        <p role="status" className={styles.note}>{historyLoading ? 'Загружаем историю…' : entries.length
          ? 'Показано ' + entries.length + ' · за всё время' : historyError ? '' : 'Операций пока нет.'}</p>
        <button type="button" disabled={historyLoading} onClick={onRefresh}><Icon name="refresh" />Обновить историю</button>
        <a href="/api/v1/partner/earnings/export" download><Icon name="download" />Выгрузить всё в CSV</a>
      </div>
    </section>
  );
}

export function PartnerDashboard(props: PartnerDashboardProps) {
  const { earnings, report, code, onCode, priceMinor } = props;
  return (
    <div className={layout.owner + ' ' + styles.partner}>
      <Header />
      <main className={layout.wrap}>
        <div className={layout.heading} id="overview">
          <h1>Кабинет партнёра</h1>
          {report.kind === 'ok' && <span>Отчёт · {date(report.data.updated_at, 'updated')} МСК</span>}
        </div>
        <Summary data={earnings} />
        <div className={styles.columns}>
          <Audience {...props} />
          <aside className={styles.aside}>
            <Links earnings={earnings} code={code} onCode={onCode} />
            <Forecast priceMinor={priceMinor} rate={earnings.commission_rate_bp} />
          </aside>
        </div>
        <History {...props} />
        <div className={styles.details}><PayoutDetailsForm /></div>
        <footer className={styles.between}><a href="/settings">← Настройки</a><a href="#overview">Наверх ↑</a></footer>
      </main>
    </div>
  );
}
