import type { CheckoutResult, OwnedPaymentIntentStatus } from '@n4/db';
import { formatMoney, type PaymentMode } from './payment-request';
import styles from './payment.module.css';

export function PaymentModeNote({ mode }: { readonly mode: PaymentMode }) {
  if (mode === 'live') return null;
  return <p className={styles.mode} role="status">{mode === 'fake'
    ? 'Демонстрационный режим: имитация оплаты, реальные деньги не списываются.'
    : 'Тестовый магазин: используется тестовая оплата, реальные деньги не списываются.'}</p>;
}
const receiptCopy = {
  unknown: 'Регистрация чека пока не подтверждена.', pending: 'Чек ожидает регистрации.',
  succeeded: 'Чек зарегистрирован. Это не подтверждает доставку письма.', canceled: 'Регистрация чека требует проверки. Обратитесь в поддержку.',
};
export function PurchaseStatus({ value }: { readonly value: CheckoutResult | OwnedPaymentIntentStatus }) {
  const isPaid = value.payment_state === 'paid', held = value.payment_state === 'needs_review', canceled = value.payment_state === 'canceled';
  const title = held ? 'Оплата требует проверки' : canceled ? 'Оплата отменена' : isPaid ? 'Оплата подтверждена' : 'Ждём подтверждения оплаты';
  return <section className={styles.status} aria-label="Статус этой оплаты">
    <PaymentModeNote mode={value.mode} />
    <h2>{title}</h2>
    {!isPaid && !canceled && !held ? <p>Результат ещё не подтверждён. Не создавайте новую оплату; проверьте эту попытку.</p> : null}
    {held ? <p>Команда проверяет эту оплату. Повторно платить не нужно.</p> : null}
    {canceled ? <p>Магазин подтвердил отмену этой оплаты. Это не подтверждение возврата денег.</p> : null}
    {value.fulfillment_state === 'granted' && value.current_period_end ? <p>Срок Pro по этой оплате: до {new Date(value.current_period_end).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })}.</p> : null}
    {value.fulfillment_state === 'blocked' ? <p>Доступ по этой оплате пока не предоставлен.</p> : null}
    {value.refund_state !== 'none' ? <p className={styles.review}>{value.refund_state === 'full' ? 'Полный возврат' : 'Частичный возврат'}{('refunded_minor' in value) ? `: ${formatMoney(value.refunded_minor)}` : ''}. Изменения доступа и комиссии рассматривает команда.</p> : null}
    <p className={styles.secondary}>{receiptCopy[value.receipt_registration]}</p>
  </section>;
}
