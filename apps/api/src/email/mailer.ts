import type { MailConfig } from '@n4/shared';
export type DeliveryState = 'accepted' | 'failed' | 'unknown';
export interface VerificationMessage { to: string; url: string }
export type MailCapture = (message: VerificationMessage) => Promise<void>;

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
    this.active++;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const config = this.config;
      const escaped = message.url.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      const request = async (): Promise<DeliveryState> => {
        const response = await this.fetchImpl('https://api.resend.com/emails', {
          method:'POST', redirect:'error', signal:controller.signal,
          headers:{ authorization:`Bearer ${config.apiKey}`, 'content-type':'application/json', 'Idempotency-Key':`n4-verify/${rowId}` },
          body:JSON.stringify({from:config.from,to:[message.to],subject:'Подтвердите почту — Тарелка',
            text:`Подтвердите почту Тарелки\n${message.url}\nЕсли вы не запрашивали письмо, проигнорируйте его.`,
            html:`<p>Подтвердите почту Тарелки</p><p><a href="${escaped}">Подтвердить адрес</a></p><p>Если вы не запрашивали письмо, проигнорируйте его.</p>`}),
        });
        if (!response.ok) { void response.body?.cancel().catch(()=>{}); return 'failed'; }
        if (!response.body) return 'unknown';
        const reader = response.body.getReader(); let size=0; const chunks: Uint8Array[]=[];
        try {
          while (true) { const next=await reader.read(); if(next.done)break;
            size+=next.value.byteLength; if(size>16384){await reader.cancel();return 'unknown';} chunks.push(next.value); }
          const parsed: unknown=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          return typeof parsed==='object' && parsed!==null && 'id' in parsed && typeof parsed.id==='string' &&
            // Conservative receipt grammar excludes all Unicode whitespace/control as well as ASCII space.
            /^[!-~]{1,256}$/.test(parsed.id) ? 'accepted' : 'unknown';
        } finally { reader.releaseLock(); }
      };
      return await Promise.race([request().catch(()=> 'unknown' as const),new Promise<DeliveryState>(resolve=>{
        timer=setTimeout(()=>{controller.abort();resolve('unknown');},8000);
      })]);
    } catch { return 'unknown'; }
    finally { if(timer)clearTimeout(timer); this.active--; }
  }
}
