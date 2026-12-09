// ЕДИНСТВЕННОЕ место, где сервис `api` читает `process.env` (FR-foundation-2).
//
// Почему единственное: страж `scripts/check-env-wiring.sh` сверяет `process.env.X`
// в исходниках СЕРВИСА с блоком `environment:` этого сервиса в `docker compose config`.
// Чтение, размазанное по общим пакетам, приписало бы переменные ВСЕМ сервисам сразу и
// превратило стража в источник ложных потерь.
//
// Ни у одной переменной ниже нет значения по умолчанию, и это не забывчивость:
// подставленный `http://localhost:3000` однажды сделал нерабочей КАЖДУЮ выданную ссылку
// при полностью зелёных тестах (`silent-fallbacks`).

import {
  attempt,
  collectConfig,
  ConfigError,
  requireOrigin,
  requirePositiveInt,
  requireText,
  requireS3Endpoint,
  requireBoolean,
  type ApiConfig,
} from '@n4/shared';
import { isValidTelegramBotTokenFormat } from './auth/token-format.js';
import { mailConfig } from './email/config.js';
import { assertPaymentsEnv } from './payments/select-provider.js';
import { buildPushConfig } from './pwa/config.js';

/** Источник значений. По умолчанию — окружение процесса; тест подставляет своё. */
export type EnvSource = Readonly<Record<string, string | undefined>>;

export function loadApiConfig(env: EnvSource = process.env): ApiConfig {
  return collectConfig<ApiConfig>((fail) => ({
    mail: attempt(fail, () => mailConfig({ N4_MAIL_MODE: env.N4_MAIL_MODE, N4_MAIL_FROM: env.N4_MAIL_FROM, N4_RESEND_API_KEY: env.N4_RESEND_API_KEY, N4_EMAIL_ABUSE_HMAC_KEY: env.N4_EMAIL_ABUSE_HMAC_KEY, NODE_ENV: env.NODE_ENV }, env.APP_ORIGIN ?? ''), { mode: 'disabled' }),
    push: attempt<Readonly<Record<string, string | undefined>>>(fail, () => {
      const slice = {
        N4_PUSH_MODE: env.N4_PUSH_MODE,
        N4_PUSH_VAPID_PUBLIC_KEY: env.N4_PUSH_VAPID_PUBLIC_KEY,
        N4_PUSH_VAPID_PRIVATE_KEY: env.N4_PUSH_VAPID_PRIVATE_KEY,
        N4_PUSH_VAPID_KEY_ID: env.N4_PUSH_VAPID_KEY_ID,
        N4_PUSH_SUBJECT: env.N4_PUSH_SUBJECT,
        N4_PUSH_ALLOWED_HOSTS: env.N4_PUSH_ALLOWED_HOSTS,
        N4_PUSH_DATA_KEYRING: env.N4_PUSH_DATA_KEYRING,
        N4_PUSH_DATA_ACTIVE_KEY_ID: env.N4_PUSH_DATA_ACTIVE_KEY_ID,
      };
      try { buildPushConfig(slice); }
      catch { throw new ConfigError('N4_PUSH_MODE', 'invalid', 'напоминания не включаются с непроверенными ключами или адресами провайдера'); }
      return slice;
    }, {}),
    databaseUrl: attempt(
      fail,
      () => requireText('DATABASE_URL', env.DATABASE_URL, 'без строки подключения не выдаётся ни одна сессия и не считается ни один потолок'),
      '',
    ),
    appOrigin: attempt(
      fail,
      () => requireOrigin('APP_ORIGIN', env.APP_ORIGIN, 'он определяет КАЖДУЮ выдаваемую наружу ссылку; с умолчанием все они повели бы на localhost'),
      '',
    ),
    storage: {
      region: attempt(fail, () => {
        const region = requireText('S3_REGION', env.S3_REGION, 'регион бакета нужен для подписи S3');
        if (!/^[a-z0-9][a-z0-9-]*$/.test(region)) throw new ConfigError('S3_REGION', 'invalid', 'регион S3 содержит недопустимые символы');
        return region;
      }, ''),
      forcePathStyle: attempt(fail, () => requireBoolean('S3_FORCE_PATH_STYLE', env.S3_FORCE_PATH_STYLE, 'способ адресации бакета должен быть задан явно'), true),
      endpoint: attempt(
        fail,
        () => requireS3Endpoint(env.S3_ENDPOINT),
        '',
      ),
      bucket: attempt(
        fail,
        () => requireText('S3_BUCKET', env.S3_BUCKET, 'без имени бакета фото пользователя некуда положить'),
        '',
      ),
      accessKey: attempt(
        fail,
        () => requireText('S3_ACCESS_KEY', env.S3_ACCESS_KEY, 'отсутствующий секрет доступа к бакету — отказ, а не анонимный доступ'),
        '',
      ),
      secretKey: attempt(
        fail,
        () => requireText('S3_SECRET_KEY', env.S3_SECRET_KEY, 'отсутствующий секрет доступа к бакету — отказ, а не анонимный доступ'),
        '',
      ),
    },
    payments: attempt(
      fail,
      () => {
        const slice = {
          N4_PAYMENTS_MODE: env.N4_PAYMENTS_MODE,
          N4_PAYMENTS_PROVIDER: env.N4_PAYMENTS_PROVIDER,
          YOOKASSA_SHOP_ID: env.YOOKASSA_SHOP_ID,
          YOOKASSA_SECRET_KEY: env.YOOKASSA_SECRET_KEY,
          YOOKASSA_TEST_MODE: env.YOOKASSA_TEST_MODE,
          YOOKASSA_RECEIPT_VAT_CODE: env.YOOKASSA_RECEIPT_VAT_CODE,
          YOOKASSA_RECEIPT_PAYMENT_SUBJECT: env.YOOKASSA_RECEIPT_PAYMENT_SUBJECT,
          YOOKASSA_RECEIPT_PAYMENT_MODE: env.YOOKASSA_RECEIPT_PAYMENT_MODE,
        };
        // Ненастроенные платежи валят СТАРТ, а не первый запрос человека к оплате.
        assertPaymentsEnv(slice);
        return slice;
      },
      // Запасное значение на случай собранного отказа: пустой срез. До провайдера дело
      // всё равно не дойдёт — `collectConfig` бросит ConfigValidationError со всеми
      // накопленными причинами.
      {} as Readonly<Record<string, string | undefined>>,
    ),
    subscription: {
      priceMinor: attempt(
        fail,
        () => requirePositiveInt('N4_SUBSCRIPTION_PRICE_MINOR', env.N4_SUBSCRIPTION_PRICE_MINOR, 'это сумма, которую списывают с человека; умолчание здесь означало бы списать не то, что объявлено'),
        0,
      ),
      periodDays: attempt(
        fail,
        () => requirePositiveInt('N4_SUBSCRIPTION_PERIOD_DAYS', env.N4_SUBSCRIPTION_PERIOD_DAYS, 'без длины периода неизвестно, до какого дня оплачен доступ'),
        0,
      ),
      holdDays: attempt(
        fail,
        () => requirePositiveInt('N4_COMMISSION_HOLD_DAYS', env.N4_COMMISSION_HOLD_DAYS, 'без окна возврата комиссия становится доступной к выплате сразу, и возврат платежа оставляет продукт в минусе'),
        0,
      ),
      scanLimitPro: attempt(
        fail,
        () => requirePositiveInt('N4_SCAN_LIMIT_PRO', env.N4_SCAN_LIMIT_PRO, 'ненастроенный потолок подписчика — это безлимит, а безлимит при комиссии 50 % съедает половину продукта (ADR-007)'),
        0,
      ),
    },
    quota: {
      // ТРИ независимые проверки (ADR-007): проверка одной переменной зеленеет при
      // отсутствующей второй, поэтому объявлены все три и каждая валит старт сама.
      scanLimitUser: attempt(
        fail,
        () => requirePositiveInt('N4_SCAN_LIMIT_USER', env.N4_SCAN_LIMIT_USER, 'незаданный личный потолок означал бы неограниченные платные вызовы от одного посетителя'),
        0,
      ),
      scanLimitDay: attempt(
        fail,
        () => requirePositiveInt('N4_SCAN_LIMIT_DAY', env.N4_SCAN_LIMIT_DAY, 'незаданный суточный потолок означал бы счёт без верхней границы'),
        0,
      ),
      escalationLimitDay: attempt(
        fail,
        () => requirePositiveInt('N4_ESCALATION_LIMIT_DAY', env.N4_ESCALATION_LIMIT_DAY, 'незаданный потолок эскалаций означал бы, что дорогая модель ограничена только вдесятеро более слабым общим потолком'),
        0,
      ),
    },
    // ValidateTelegramBotTokenFormat (FR-consent-and-telegram-auth-4): compose уже валит старт
    // на ОТСУТСТВИИ/ПУСТОТЕ (`${TELEGRAM_BOT_TOKEN:?…}`, foundation); здесь — ДОПОЛНИТЕЛЬНАЯ
    // проверка ФОРМАТА, чтобы синтаксически невалидный токен не долетал необработанным
    // исключением до первого вычисления HMAC внутри verify-init-data.ts.
    telegramBotToken: attempt(
      fail,
      () => {
        const value = requireText(
          'TELEGRAM_BOT_TOKEN',
          env.TELEGRAM_BOT_TOKEN,
          'без токена бота вход через Telegram Mini App неисполним',
        );
        if (!isValidTelegramBotTokenFormat(value)) {
          throw new ConfigError(
            'TELEGRAM_BOT_TOKEN',
            'invalid',
            'токен бота имеет неверный формат',
            'ожидалось <цифры>:<35 символов A-Za-z0-9_->',
          );
        }
        return value;
      },
      '',
    ),
    rateLimits: {
      // Числа канона §7 (DEC-A-013): 30 мутаций и 120 чтений в минуту на один ip_prefix.
      // Переменной они сделаны намеренно — предел, который нельзя подкрутить под машину,
      // однажды отключают целиком. Отсутствие значения валит старт наравне с потолками.
      mutatePerMinute: attempt(
        fail,
        () => requirePositiveInt('N4_RATE_LIMIT_MUTATE_PER_MIN', env.N4_RATE_LIMIT_MUTATE_PER_MIN, 'без порога мутирующие маршруты перебираются бесплатно, и ограничение частоты не существует'),
        0,
      ),
      readPerMinute: attempt(
        fail,
        () => requirePositiveInt('N4_RATE_LIMIT_READ_PER_MIN', env.N4_RATE_LIMIT_READ_PER_MIN, 'без порога чтение перебирается бесплатно, и ограничение частоты не существует'),
        0,
      ),
    },
  }));
}

/** Имена переменных, проверенных при старте. В журнал уходят ИМЕНА, значения — никогда. */
export const API_REQUIRED_VARIABLES: readonly string[] = [
  'N4_MAIL_MODE',
  'DATABASE_URL',
  'APP_ORIGIN',
  'S3_REGION',
  'S3_FORCE_PATH_STYLE',
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY',
  'S3_SECRET_KEY',
  'N4_SCAN_LIMIT_USER',
  'N4_SCAN_LIMIT_DAY',
  'N4_ESCALATION_LIMIT_DAY',
  'N4_RATE_LIMIT_MUTATE_PER_MIN',
  'N4_RATE_LIMIT_READ_PER_MIN',
  'TELEGRAM_BOT_TOKEN',
  'N4_SUBSCRIPTION_PRICE_MINOR',
  'N4_SUBSCRIPTION_PERIOD_DAYS',
  'N4_COMMISSION_HOLD_DAYS',
  'N4_SCAN_LIMIT_PRO',
  'N4_PAYMENTS_MODE',
];
