import { randomBytes } from 'node:crypto';

// 32 знака, без I/O/0/1. Пять бит на знак дают равные вероятности всех вариантов.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ATTEMPTS = 8;

export function generatePartnerCode(): string {
  return Array.from(randomBytes(8), byte => ALPHABET[byte & 31]).join('');
}

/** Только INSERT под UNIQUE решает, свободен ли код. Ошибки БД не являются коллизиями. */
export async function reservePartnerCode(
  insert: (code: string) => Promise<boolean>,
  generate: () => string = generatePartnerCode,
): Promise<string> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const code = generate();
    if (await insert(code)) return code;
  }
  throw new Error('partner_code_attempts_exhausted');
}
