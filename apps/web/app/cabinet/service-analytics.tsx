'use client';

import { useEffect, useState } from 'react';
import type { ServiceAnalytics } from '@n4/shared';
import { money } from './owner-money';
import styles from './service-analytics.module.css';

export function formatMeasuredCost(value: string | null): string {
  if (value === null || typeof value !== 'string' || value.trim() === '' || !Number.isFinite(Number(value))) return 'нет данных';
  const cost = Number(value);
  return `$${cost > 0 && cost < 1e-9 ? cost.toExponential(3) : cost.toLocaleString('ru-RU', { maximumFractionDigits: 12 })}`;
}

const count = new Intl.NumberFormat('ru-RU');
const plural = new Intl.PluralRules('ru-RU');
function tokens(value: string | null): string {
  return value !== null && /^\d+$/.test(value) ? count.format(BigInt(value)) : 'нет данных';
}

function withUnit(n: number, unit: 'сеанс' | 'аккаунт'): string {
  const form = plural.select(n);
  return `${count.format(n)} ${unit}${form === 'one' ? '' : form === 'few' ? 'а' : 'ов'}`;
}

function Meter({ value, total }: { value: number; total: number }) {
  // The actual counts are visible even when the denominator is zero.
  return <div className={styles.meter} aria-hidden="true">
    <i style={{ width: total > 0 ? `${100 * value / total}%` : '0%' }} />
  </div>;
}

function AnalyticsCards({ usage, payments, funnel }: ServiceAnalytics) {
  const steps = [
    ['Открыли подбор', funnel.lentaOpenedScans],
    ['Увидели магазины', funnel.lentaStoresScans],
    ['Получили товары', funnel.lentaProductsScans],
    ['Создали ссылку', funnel.lentaCartScans],
    ['Открыли корзину', funnel.lentaCartOpenedScans],
  ] as const;
  // Counts refer to distinct scans for each event. Missing events can make a later step larger.
  const largest = Math.max(...steps.map(([, n]) => n));
  return <div className={styles.cards}>
    <article>
      <h3>Расходы на модели</h3>
      <dl>
        <dt>Всего учтено</dt><dd>{formatMeasuredCost(usage.knownCostUsd)}</dd>
        <dt>За один разбор</dt><dd>{formatMeasuredCost(usage.costPerFullyPricedScanUsd)}</dd>
        <dt>Вызовы с ценой</dt><dd>{count.format(usage.pricedAttempts)} из {count.format(usage.liveAttempts)}</dd>
      </dl>
      <Meter value={usage.pricedAttempts} total={usage.liveAttempts} />
      <small>{usage.liveAttempts === 0 ? 'За период не было рабочих вызовов моделей.' : <>
        Вызовов без цены — {count.format(usage.unknownCostAttempts)}. Среднее по разборам с полной стоимостью ({count.format(usage.fullyPricedScans)}).
      </>}</small>
      <details>
        <summary>Модели и токены</summary>
        {usage.byModel.map(model => <small key={`${model.provider}:${model.model}`}>
          <b>{model.model}</b> · {formatMeasuredCost(model.costUsd)} · с ценой {count.format(model.priced)} из {count.format(model.attempts)}
        </small>)}
        <small>Токены на входе — {tokens(usage.inputTokens)}, на выходе — {tokens(usage.outputTokens)}.</small>
        <small>Расход в USD по данным провайдера. Демо-вызовы исключены ({usage.demoAttempts}). Данные до начала учёта не восстановлены.</small>
      </details>
    </article>
    <article>
      <h3>Подписка Pro</h3>
      <dl>
        <dt>Открыли Pro</dt><dd>{withUnit(funnel.proViewSessions, 'сеанс')}</dd>
        <dt>Начали оплату</dt><dd>{withUnit(funnel.checkoutAccounts, 'аккаунт')}</dd>
        <dt>Оплатили впервые</dt><dd>{withUnit(funnel.convertedCheckoutAccounts, 'аккаунт')}</dd>
      </dl>
      <Meter value={funnel.convertedCheckoutAccounts} total={funnel.checkoutAccounts} />
      <small>{funnel.checkoutToPaidPercent === null ? 'Для расчёта конверсии пока нет данных.' :
        `${funnel.checkoutToPaidPercent.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} % из тех, кто начал оплату, впервые оформили подписку.`}</small>
      <details>
        <summary>Платежи за период</summary>
        <small>Первые {payments.firstPayments} · Повторные {payments.repeatPayments} · Возвраты {payments.refunds}</small>
        <small>Выручка до комиссии {money(payments.grossMinor)}, после комиссии {money(payments.netMinor)}.</small>
        <small>Возвраты относятся к платежам за выбранный период. Демо-платежи исключены ({payments.demoPayments}).</small>
      </details>
    </article>
    <article>
      <h3>Путь в «Ленту»</h3>
      <ol className={styles.bars}>
        {steps.map(([label, n]) => <li key={label}>
          <p>{label}<b>{count.format(n)}</b></p>
          <Meter value={n} total={largest} />
        </li>)}
      </ol>
      <small>Число разборов на каждом этапе. При закрытии страницы возможны пропуски. Переход в корзину не подтверждает покупку.</small>
    </article>
  </div>;
}

function dateRange(days: number) {
  const through = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date());
  const from = new Date(Date.parse(`${through}T00:00:00Z`) - (days - 1) * 86400000).toISOString().slice(0, 10);
  return { from, through };
}

function rangeLabel({ from, through }: ServiceAnalytics['range']): string {
  const format = (date: string, year: boolean) => new Date(date).toLocaleDateString('ru-RU', {
    day: 'numeric', month: 'long', year: year ? 'numeric' : undefined, timeZone: 'UTC',
  }).replace(/\s*г\.$/, '');
  return `${format(from, from.slice(0, 4) !== through.slice(0, 4))} — ${format(through, true)} МСК`;
}

export function ServiceAnalyticsPanel() {
  const [days, setDays] = useState(30);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<ServiceAnalytics | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { from, through } = dateRange(days);
    setData(null); setError(false);
    void fetch(`/api/v1/admin/analytics?from=${from}&through=${through}`, { credentials: 'same-origin', signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Analytics unavailable');
        const { data: report } = await response.json() as { data?: ServiceAnalytics };
        if (!report?.range || report.range.from !== from || report.range.through !== through ||
            !Array.isArray(report.usage?.byModel) || !report.funnel || !report.payments ||
            (report.funnel.checkoutToPaidPercent !== null && !Number.isFinite(report.funnel.checkoutToPaidPercent))) throw new Error('Invalid report');
        if (!controller.signal.aborted) setData(report);
      }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [days, attempt]);
  return <section id="analytics" className={styles.analytics} aria-label="аналитика сервиса">
    <div className={styles.heading}>
      <h2>Аналитика</h2>
      <div className={styles.period}>
        <select value={days} onChange={(event) => { setData(null); setDays(Number(event.target.value)); }} aria-label="период аналитики">
          {[7, 30, 90].map(d => <option value={d} key={d}>{d} дней</option>)}
        </select>
        {data && <span>{rangeLabel(data.range)}</span>}
      </div>
    </div>
    {error ? <div role="alert">Не удалось загрузить аналитику. <button type="button" onClick={() => setAttempt(n => n + 1)}>Повторить</button></div>
      : data ? <AnalyticsCards {...data} /> : <p role="status">Загружаем данные…</p>}
  </section>;
}
