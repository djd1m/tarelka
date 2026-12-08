'use client';

import { useEffect, useState } from 'react';
import type { ServiceAnalytics } from '@n4/shared';

export function formatMeasuredCost(value: string | null): string {
  if (value === null) return 'нет данных';
  const cost = Number(value);
  return `$${cost > 0 && cost < 1e-9 ? cost.toExponential(3) : cost.toLocaleString('ru-RU', { maximumFractionDigits: 12 })}`;
}
function rub(value: number): string {
  return (value / 100).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB' });
}

export function ServiceAnalyticsPanel() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<ServiceAnalytics | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const through = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(new Date());
    const from = new Date(Date.parse(`${through}T00:00:00Z`) - (days - 1) * 86400000).toISOString().slice(0, 10);
    setData(null); setError(false);
    void fetch(`/api/v1/admin/analytics?from=${from}&through=${through}`, { credentials: 'same-origin', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Analytics unavailable');
        const body = await response.json() as { data?: ServiceAnalytics };
        if (!body.data?.usage || !body.data.funnel || !body.data.payments) throw new Error('Invalid report');
        if (!controller.signal.aborted) setData(body.data);
      }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [days]);
  return <section className="card service-analytics" aria-label="аналитика сервиса">
    <h3>Расходы и использование</h3>
    <label>Период <select value={days} onChange={(event) => setDays(Number(event.target.value))} aria-label="период аналитики"><option value={7}>7 дней</option><option value={30}>30 дней</option><option value={90}>90 дней</option></select></label>
    {error ? <p role="alert">Не удалось загрузить аналитику.</p> : !data ? <p role="status">Загружаем данные…</p> : <>
      <p className="muted">{data.range.from} — {data.range.through}, московское время. Учёт токенов и действий начат с этого обновления; старые значения не восстановлены.</p>
      <div className="cabinet__grid">
        <div className="tile"><span className="tile__label">Известный расход на модели</span><span className="tile__value num">{formatMeasuredCost(data.usage.knownCostUsd)}</span></div>
        <div className="tile"><span className="tile__label">Средний расход на разбор</span><span className="tile__value num">{formatMeasuredCost(data.usage.costPerFullyPricedScanUsd)}</span></div>
        <div className="tile"><span className="tile__label">Вызовы с известной стоимостью</span><span className="tile__value num">{data.usage.pricedAttempts} / {data.usage.liveAttempts}</span></div>
        <div className="tile"><span className="tile__label">Входные / выходные токены с измерением</span><span className="tile__value num">{data.usage.inputTokens ?? '—'} / {data.usage.outputTokens ?? '—'}</span></div>
      </div>
      <p className="muted">Стоимость — по данным провайдера в USD. У {data.usage.unknownCostAttempts} вызовов она неизвестна. Среднее рассчитано по {data.usage.fullyPricedScans} завершённым разборам с известной стоимостью всех попыток.</p>
      {data.usage.byModel.map((model) => <p key={`${model.provider}:${model.model}`}><strong>{model.model}</strong>: {model.attempts} вызовов, измерено {model.priced}, расход {formatMeasuredCost(model.costUsd)}.</p>)}
      <h3>Pro и оплаты</h3>
      <p>Открыли Pro: {data.funnel.proViewSessions} сессий. Начали первую настоящую оплату: {data.funnel.checkoutAccounts} аккаунтов.</p>
      <p>Первая успешная оплата после начала оформления: {data.funnel.convertedCheckoutAccounts} из {data.funnel.checkoutAccounts} — {data.funnel.checkoutToPaidPercent === null ? 'нет данных' : `${data.funnel.checkoutToPaidPercent.toFixed(1)} %`}.</p>
      <p>Первые оплаты: {data.payments.firstPayments}. Повторные: {data.payments.repeatPayments}. Возвращённые оплаты выбранного периода: {data.payments.refunds}.</p>
      <p>Успешные оплаты: {rub(data.payments.grossMinor)}; после комиссии платёжного провайдера: {rub(data.payments.netMinor)}.</p>
      <h3>Лента</h3>
      <p>Открыли подбор: {data.funnel.lentaOpenedScans} → получили магазины: {data.funnel.lentaStoresScans} → получили товары: {data.funnel.lentaProductsScans} → создали ссылку: {data.funnel.lentaCartScans} → нажали переход в корзину: {data.funnel.lentaCartOpenedScans}.</p>
      <p className="muted">Считаются уникальные разборы на каждом этапе. Переход в корзину не подтверждает покупку в Ленте. Браузерные события могут не дойти при закрытии страницы.</p>
      <p className="muted">Демонстрационные вызовы моделей: {data.usage.demoAttempts}; демонстрационные оплаты: {data.payments.demoPayments}. Они исключены из расхода и настоящих оплат.</p>
    </>}
  </section>;
}
