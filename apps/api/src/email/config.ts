import { ConfigError, requireText, type MailConfig } from '@n4/shared';

export function mailConfig(env: Readonly<Record<string, string | undefined>>, origin: string): MailConfig {
  const mode = env.N4_MAIL_MODE;
  if (mode === 'disabled') return { mode };
  if (mode !== 'test' && mode !== 'resend') throw new ConfigError('N4_MAIL_MODE', 'invalid', 'задайте disabled, test или resend; отправка не настроена');
  if (mode === 'test' && env.NODE_ENV !== 'test') throw new ConfigError('N4_MAIL_MODE', 'invalid', 'test разрешён только при NODE_ENV=test');
  const abuseKey = requireText('N4_EMAIL_ABUSE_HMAC_KEY', env.N4_EMAIL_ABUSE_HMAC_KEY, 'нужен независимый ключ защиты отправки');
  if (!/^[a-f0-9]{64}$/i.test(abuseKey)) throw new ConfigError('N4_EMAIL_ABUSE_HMAC_KEY', 'invalid', 'нужны 32 случайных байта в 64 hex символах');
  if (mode === 'test') return { mode, abuseKey };
  const from = requireText('N4_MAIL_FROM', env.N4_MAIL_FROM, 'нужен отправитель подтверждённого домена');
  if (from.length > 254 || [...from].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) || !/^(?:[^<>]+ <)?[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:>)?$/.test(from) || (from.includes('<') !== from.endsWith('>'))) {
    throw new ConfigError('N4_MAIL_FROM', 'invalid', 'нужен один mailbox без управляющих символов');
  }
  const apiKey = requireText('N4_RESEND_API_KEY', env.N4_RESEND_API_KEY, 'без ключа реальная отправка запрещена');
  if (!/^re_[A-Za-z0-9_-]+$/.test(apiKey)) throw new ConfigError('N4_RESEND_API_KEY', 'invalid', 'неверный формат ключа Resend');
  let https = false;
  try { https = new URL(origin).protocol === 'https:'; } catch { /* the named config refusal below owns this boundary */ }
  if (!https) throw new ConfigError('APP_ORIGIN', 'invalid', 'ссылки писем требуют HTTPS');
  return { mode, abuseKey, from, apiKey };
}
