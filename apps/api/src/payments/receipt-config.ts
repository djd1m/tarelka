import { ConfigError } from '@n4/shared';
import type { ReceiptSnapshot } from '@n4/db';

export type ReceiptProfile = Omit<ReceiptSnapshot, 'email'>;
/** The owner's selected service profile. Fake uses it explicitly, never as live fallback. */
export const FAKE_RECEIPT_PROFILE: ReceiptProfile = Object.freeze({
  version: 1, solution: 'yoo_receipt', vatCode: 1,
  paymentSubject: 'service', paymentMode: 'full_payment', internet: true,
});

export interface ReceiptEnv {
  readonly YOOKASSA_RECEIPT_VAT_CODE?: string;
  readonly YOOKASSA_RECEIPT_PAYMENT_SUBJECT?: string;
  readonly YOOKASSA_RECEIPT_PAYMENT_MODE?: string;
}

export function parseReceiptProfile(env: ReceiptEnv): ReceiptProfile {
  for (const [key, expected] of [
    ['YOOKASSA_RECEIPT_VAT_CODE', '1'],
    ['YOOKASSA_RECEIPT_PAYMENT_SUBJECT', 'service'],
    ['YOOKASSA_RECEIPT_PAYMENT_MODE', 'full_payment'],
  ] as const) {
    const value = env[key];
    if (value !== expected) throw new ConfigError(key, value === undefined ? 'missing' : value === '' ? 'empty' : 'invalid',
      'требуется явно подтверждённый профиль чеков ЮKassa для услуги');
  }
  return FAKE_RECEIPT_PROFILE;
}
