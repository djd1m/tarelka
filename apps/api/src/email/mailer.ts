import type { MailConfig } from '@n4/shared';
export type DeliveryState = 'accepted' | 'failed' | 'unknown';
export interface VerificationMessage { to: string; url: string }
export type MailCapture = (message: VerificationMessage) => Promise<void>;

const RESEND_URL = 'https://api.resend.com/emails';

/** routes.ts supplies the configured application origin. Never reconstruct a link from recipient data. */
function verificationContent(link: string) {
  let url: URL;
  try { url = new URL(link); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.search ||
      url.href !== link || !/^#token=[A-Za-z0-9_-]+$/.test(url.hash)) return null;
  const registration = url.pathname === '/auth/confirm-registration';
  if (!registration && url.pathname !== '/auth/verify-email') return null;

  const title = registration ? 'Завершите регистрацию' : 'Подтвердите почту';
  const instruction = registration
    ? 'Чтобы создать аккаунт, откройте сайт и нажмите «Подтвердить регистрацию». В другом браузере потребуется пароль, который вы указали при регистрации.'
    : 'Войдите в тот же аккаунт, из которого запросили письмо, и нажмите «Подтвердить адрес».';
  const lifetime = 'Ссылка действует 24 часа. Если вы запросили новое письмо, используйте последнюю ссылку.';
  const footer = 'Если вы не запрашивали это письмо, просто удалите его. Никому не пересылайте ссылку.';
  const subject = title + ' в «Тарелке»';
  const href = link.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return {
    subject,
    text: [subject, instruction, link, lifetime, footer].join('\n\n'),
    html: `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${subject}</title></head>
<body style="margin:0;background:#f1ece2;color:#17121c;font:16px/1.5 Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:500px;background:#fbf8f2;border-radius:20px">
<tr><td style="padding:24px;text-align:left">
<p style="margin:0 0 24px"><strong style="display:inline-block;padding:5px 14px;background:#1b1523;color:#ffc531;border-radius:24px">Тарелка</strong></p>
<h1 style="margin:0 0 12px;font-size:26px;line-height:1.2">${title}</h1>
<p style="margin:0">${instruction}</p>
<p style="margin:24px 0"><a href="${href}" rel="noreferrer noopener" style="display:inline-block;padding:14px 20px;background:#ffc531;color:#17121c;border-radius:14px;font-weight:bold;text-decoration:none">Перейти в «Тарелку»</a></p>
<p style="margin:0">${lifetime}</p>
<p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #e4ddd1;font-size:14px;color:#625b6a">${footer}</p>
</td></tr></table></td></tr></table></body></html>`,
  };
}

async function deliveryState(response: Response, signal: AbortSignal): Promise<DeliveryState> {
  if (!response.ok || response.redirected || (response.url && response.url !== RESEND_URL) || signal.aborted) {
    void response.body?.cancel().catch(() => {});
    return response.ok ? 'unknown' : 'failed';
  }
  if (!response.body) return 'unknown';
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16384) { cancel(); return 'unknown'; }
      chunks.push(value);
    }
    if (signal.aborted) return 'unknown';
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    // Conservative receipt grammar excludes all Unicode whitespace/control as well as ASCII space.
    return typeof parsed === 'object' && parsed !== null && 'id' in parsed && typeof parsed.id === 'string'
      && /^[!-~]{1,256}$/.test(parsed.id) ? 'accepted' : 'unknown';
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

export function syntheticRecipient(to: string): boolean {
  const domain = to.split('@')[1]?.toLowerCase();
  return !!domain && (domain.endsWith('.test') || domain.endsWith('.invalid') ||
    ['example.com','example.net','example.org'].some(d => domain === d || domain.endsWith('.'+d)));
}

/** One instance per API process; test capture is injected, never a public token endpoint. */
export class VerificationMailer {
  private active = 0;
  constructor(private readonly config: MailConfig, private readonly capture?: MailCapture,
    private readonly fetchImpl: typeof fetch = fetch) {}
  get available(): boolean { return this.config.mode === 'resend' || (this.config.mode === 'test' && this.capture !== undefined); }
  get full(): boolean { return this.active >= 4; }
  async send(message: VerificationMessage, rowId: string): Promise<DeliveryState> {
    if (!this.available || this.full) return 'failed';
    if (this.config.mode === 'test') {
      if (!syntheticRecipient(message.to) || !this.capture) return 'failed';
      try { await this.capture(message); return 'accepted'; } catch { return 'failed'; }
    }
    if (this.config.mode !== 'resend') return 'failed';
    const content = verificationContent(message.url);
    if (!content) return 'failed';
    this.active++;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const config = this.config;
      const request = async (): Promise<DeliveryState> => {
        const response = await this.fetchImpl(RESEND_URL, {
          method:'POST', redirect:'error', signal:controller.signal,
          headers:{
            authorization:`Bearer ${config.apiKey}`,
            'content-type':'application/json',
            'cache-control':'no-store',
            'Idempotency-Key':`n4-verify/${rowId}`,
          },
          body:JSON.stringify({from:config.from,to:[message.to], ...content}),
        });
        return deliveryState(response, controller.signal);
      };
      return await Promise.race([request().catch(()=> 'unknown' as const),new Promise<DeliveryState>(resolve=>{
        timer=setTimeout(()=>{controller.abort();resolve('unknown');},8000);
      })]);
    } catch { return 'unknown'; }
    finally { if(timer)clearTimeout(timer); this.active--; }
  }
}
