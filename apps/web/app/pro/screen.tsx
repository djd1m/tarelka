'use client';

// Экран подписки Pro (фича `subscription-and-commission`, OWN-001/002/008).
//
// ЧЕСТНОСТЬ ЭКРАНА — не стиль, а требование, заслуженное продуктом-источником: практики,
// за которые магазин приложений наказал Cal AI, здесь не воспроизводятся. Отсюда четыре
// свойства, каждое проверяется снимком разметки:
//   1. цена названа ЧИСЛОМ и периодом до нажатия, а не после;
//   2. бесплатный разовый пакет назван ТУТ ЖЕ, без обещания его обновления;
//   3. отмена описана ДО оплаты, а не спрятана в настройках;
//   4. ничего не обещается сверх того, что есть: никакого «пробного периода», которого нет.

import { useEffect, useState } from 'react';
import { recordClientEvent } from '../analytics-client';
import { PromoCode } from './promo-code';
import { LegalLinks } from '../legal/legal-links';

export interface ProScreenProps {
  readonly priceMinor: number;
  readonly scanLimitFree: number;
  readonly scanLimitPro: number;
  readonly status?: 'none' | 'active' | 'past_due' | 'canceled' | 'expired';
  /** Режим платежей. `fake` — стенд: кнопка выдаёт подписку, НЕ списывая денег, и это
   * обязано быть написано на экране. Кнопка «оформить за 1000 ₽», которая ничего не
   * списывает, — ложь, даже если она в нашу пользу (`honest-configuration.md`). */
  readonly paymentsMode?: 'fake' | 'live';
}

/** Копейки → «1000 ₽». Дробная часть показывается, ТОЛЬКО если она есть: «1000,00 ₽»
 * читается как цена с подвохом, а её здесь нет. */
export function formatPrice(priceMinor: number): string {
  const major = Math.floor(priceMinor / 100);
  const minor = priceMinor % 100;
  const number = minor === 0 ? String(major) : `${major},${String(minor).padStart(2, '0')}`;
  return `${number} ₽`;
}

function attemptCount(limit: number): string {
  const form = new Intl.PluralRules('ru-RU').select(limit);
  const noun = form === 'one' ? 'попытка' : form === 'few' ? 'попытки' : 'попыток';
  return `${limit} ${noun} распознавания`;
}

function QuotaExplanation() {
  return <p className="pro__free">Принятое в обработку фото учитывается и при ошибке или отказе распознавания. Повторная обработка и автоматическое уточнение могут расходовать дополнительные попытки.</p>;
}

function ProNavigation() {
  return <nav className="legal-page__navigation" aria-label="разделы"><a href="/">Распознать еду</a><a href="/settings">Настройки</a></nav>;
}

async function startCheckout(): Promise<{ url: string } | { error: string; needsLogin?: boolean }> {
  const response = await fetch('/api/v1/subscription/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ idempotency_key: crypto.randomUUID() }),
  });
  if (response.ok) {
    const body = (await response.json()) as { data?: { redirect_url?: string } };
    const url = body.data?.redirect_url;
    if (typeof url === 'string' && url !== '') return { url };
    return { error: 'Платёжная страница недоступна. Попробуйте позже.' };
  }
  const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
  // OWN-012: вход — по почте в настройках (Telegram — вторая очередь). Подписка привязывается
  // к аккаунту, а не к браузеру: без входа оплата потерялась бы вместе с cookie.
  if (body?.error?.code === 'account_required') return { error: 'Чтобы оформить подписку, войдите или зарегистрируйтесь в настройках — подписка привязывается к аккаунту, а не к браузеру.', needsLogin: true };
  if (body?.error?.code === 'already_subscribed') return { error: 'Подписка уже действует.' };
  if (body?.error?.code === 'payment_provider_unavailable') return { error: 'Платёжный сервис временно недоступен. Деньги не списаны, попробуйте ещё раз.' };
  return { error: 'Не удалось начать оплату. Деньги не списаны.' };
}

export function ProScreen({ priceMinor, scanLimitFree, scanLimitPro, status = 'none', paymentsMode = 'live' }: ProScreenProps) {
  useEffect(() => { recordClientEvent('pro_view'); }, []);
  const [access, setAccess] = useState<{ status: ProScreenProps['status']; ends: string | null }>({ status, ends: null });
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/v1/subscription', { credentials: 'same-origin', signal: controller.signal }).then(async (response) => {
      if (!response.ok) return;
      const body = await response.json() as { data?: { status?: ProScreenProps['status']; current_period_end?: unknown } };
      const current = body.data;
      if (current && typeof current.current_period_end === 'string' && Number.isFinite(Date.parse(current.current_period_end)) && (current.status === 'active' || current.status === 'canceled' || current.status === 'expired' || current.status === 'past_due')) {
        if (!controller.signal.aborted) setAccess({ status: current.status, ends: current.current_period_end });
      }
    }).catch(() => undefined);
    return () => controller.abort();
  }, []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);

  const onSubscribe = (): void => {
    setPending(true);
    setError(null);
    setNeedsLogin(false);
    startCheckout()
      .then((outcome) => {
        if ('url' in outcome) {
          window.location.href = outcome.url;
          return;
        }
        setError(outcome.error);
        setNeedsLogin(outcome.needsLogin === true);
      })
      .catch(() => setError('Не удалось начать оплату: проверьте соединение. Деньги не списаны.'))
      .finally(() => setPending(false));
  };

  if ((access.status === 'active' || access.status === 'canceled') && (access.ends === null ? status === 'active' : Date.parse(access.ends) > Date.now())) {
    return (
      <main className="page" aria-label="подписка Pro">
        <ProNavigation />
        <div className="card">
          <h1 className="pro__title">Подписка действует</h1>
          <p className="pro__line">Ваш лимит Pro: {attemptCount(scanLimitPro)} в сутки.</p>
          <p className="pro__line">Дневной лимит Pro обновляется в 00:00 по Москве.</p>
          <QuotaExplanation />
          <p className="pro__cancel">{access.status === 'canceled' && access.ends ? `Продление отменено. Pro действует до ${new Date(access.ends).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })}.` : 'Для продления потребуется новая оплата. Автоматических списаний нет.'}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="page" aria-label="подписка Pro">
      <ProNavigation />
      <div className="card">
        <h1 className="pro__title">Pro</h1>
        {paymentsMode === 'fake' ? (
          <p className="pro__demo" role="status">
            Демонстрационный режим: приём платежей ещё не подключён. Кнопка ниже оформит подписку,
            НЕ списывая денег.
          </p>
        ) : null}
        {/* Цена — ЧИСЛОМ и до нажатия. */}
        <p className="pro__price">{formatPrice(priceMinor)} в месяц</p>
        <p className="pro__line">Pro: {attemptCount(scanLimitPro)} в сутки.</p>
        <p className="pro__line">Дневной лимит Pro обновляется в 00:00 по Москве.</p>
        {/* Бесплатный пакет назван ЗДЕСЬ ЖЕ, а не спрятан. */}
        <p className="pro__free">
          Без подписки продукт продолжает работать: бесплатный пакет — {attemptCount(scanLimitFree)} за всё время. Этот пакет не обновляется.

        </p>
        <QuotaExplanation />
        {/* Отмена описана ДО оплаты. */}
        <p className="pro__cancel">Отменить можно в любой момент — порядок отказа и возврата средств описан в публичной оферте.</p>
        <div className="legal-notice">
          <p>Перед оформлением подписки ознакомьтесь с публичной офертой и политикой конфиденциальности.</p>
          <LegalLinks newTab />
        </div>
        <button type="button" className="btn btn--primary btn--wide" style={{ whiteSpace: 'normal', textAlign: 'center' }} onClick={onSubscribe} disabled={pending}>
          {pending
            ? 'Открываем оплату…'
            : paymentsMode === 'fake'
              ? 'Оформить (демо, деньги не списываются)'
              : `Оформить за ${formatPrice(priceMinor)}`}
        </button>
        {error !== null ? (
          <p className="pro__error" role="alert">
            {error}
          </p>
        ) : null}
        {needsLogin ? (
          <a className="btn btn--accent btn--wide" style={{ whiteSpace: 'normal', textAlign: 'center' }} href="/settings">
            Войти или зарегистрироваться
          </a>
        ) : null}
        {/* Второй вход для партнёрского кода — для тех, кто пришёл без ссылки блогера. */}
        <PromoCode />
      </div>
    </main>
  );
}
