import { afterEach, describe, expect, it, vi } from 'vitest';
import { mailConfig } from '../../apps/api/src/email/config.js';
import { VerificationMailer, syntheticRecipient } from '../../apps/api/src/email/mailer.js';
const secret='b2'.repeat(32);
const env={N4_MAIL_MODE:'resend',N4_MAIL_FROM:'Тарелка <auth@example.test>',N4_RESEND_API_KEY:'re_synthetic_key',N4_EMAIL_ABUSE_HMAC_KEY:secret};
const config=mailConfig(env,'https://tarelka.test');
const message={to:'alice@example.test',url:'https://tarelka.test/auth/verify-email#token=synthetic'};
afterEach(()=>{vi.useRealTimers();});
describe('email configuration is explicit and API-only',()=>{
  it.each([undefined,'',' ', 'RESEND','smtp','unknown'])('refuses missing/invalid mode %s',mode=>{
    expect(()=>mailConfig({...env,N4_MAIL_MODE:mode},'https://tarelka.test')).toThrow('N4_MAIL_MODE');
  });
  it.each(['N4_MAIL_FROM','N4_RESEND_API_KEY','N4_EMAIL_ABUSE_HMAC_KEY'])('refuses each missing enabled field: %s',field=>{
    for(const bad of [undefined,''])expect(()=>mailConfig({...env,[field]:bad},'https://tarelka.test')).toThrow(field);
  });
  it('disabled needs no secrets; production cannot enter test',()=>{
    expect(mailConfig({N4_MAIL_MODE:'disabled'},'https://tarelka.test')).toEqual({mode:'disabled'});
    expect(()=>mailConfig({N4_MAIL_MODE:'test',NODE_ENV:'production',N4_EMAIL_ABUSE_HMAC_KEY:secret},'https://tarelka.test')).toThrow();
    expect(mailConfig({N4_MAIL_MODE:'test',NODE_ENV:'test',N4_EMAIL_ABUSE_HMAC_KEY:secret},'https://tarelka.test')).toEqual({mode:'test',abuseKey:secret});
  });
  it.each(['a@example.test\r\nBcc: other@example.test','a@example.test,b@example.test','a@example.test>','<a@example.test',''])('rejects sender injection or multiple mailboxes: %s',from=>{
    expect(()=>mailConfig({...env,N4_MAIL_FROM:from},'https://tarelka.test')).toThrow();
  });
  it('refuses invalid HMAC/key and non-HTTPS live origin',()=>{
    expect(()=>mailConfig({...env,N4_EMAIL_ABUSE_HMAC_KEY:'nothex'},'https://tarelka.test')).toThrow();
    expect(()=>mailConfig({...env,N4_RESEND_API_KEY:'re_bad\nkey'},'https://tarelka.test')).toThrow();
    expect(()=>mailConfig(env,'http://tarelka.test')).toThrow('APP_ORIGIN');
  });
});
describe('bounded Resend adapter without real network',()=>{
  it('uses fixed endpoint, server credentials, row idempotency key and escaped body',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response('{"id":"receipt-1"}'));
    const mailer=new VerificationMailer(config,undefined,fetcher);
    expect(await mailer.send(message,'row-id')).toBe('accepted');
    expect(fetcher.mock.calls[0]![0]).toBe('https://api.resend.com/emails');
    expect(fetcher.mock.calls[0]![1]).toMatchObject({method:'POST',redirect:'error',headers:{'Idempotency-Key':'n4-verify/row-id',authorization:'Bearer re_synthetic_key'}});
  });
  it.each(['{}','{"id":""}','{"id":"white space"}','invalid','{"id":22}'])('ambiguous successful response is unknown: %s',body=>new VerificationMailer(config,undefined,vi.fn<typeof fetch>().mockResolvedValue(new Response(body))).send(message,'row').then(x=>expect(x).toBe('unknown')));
  it.each(['\u00a0','\u0085','\u202f','\u200b','\u202e','\u2066','\ufeff','\u001b','\u007f'])('Unicode space/control receipt is unknown: %j',async forbidden=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({id:'receipt'+forbidden+'id'})));
    expect(await new VerificationMailer(config,undefined,fetcher).send(message,'row')).toBe('unknown');
  });
  it('accepts a bounded printable ASCII receipt and rejects length257',async()=>{
    for(const [id,expected] of [['x'.repeat(256),'accepted'],['x'.repeat(257),'unknown']] as const){
      const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({id})));
      expect(await new VerificationMailer(config,undefined,fetcher).send(message,'row')).toBe(expected);
    }
  });
  it('non2xx is failed and body over16KiB is unknown',async()=>{
    expect(await new VerificationMailer(config,undefined,vi.fn<typeof fetch>().mockResolvedValue(new Response('refused',{status:429}))).send(message,'row')).toBe('failed');
    expect(await new VerificationMailer(config,undefined,vi.fn<typeof fetch>().mockResolvedValue(new Response('x'.repeat(16385)))).send(message,'row')).toBe('unknown');
    expect(await new VerificationMailer(config,undefined,vi.fn<typeof fetch>().mockRejectedValue(new Error('synthetic transport'))).send(message,'row')).toBe('unknown');
  });
  it('times out at8s, limits four requests and releases every slot',async()=>{
    vi.useFakeTimers();const fetcher=vi.fn<typeof fetch>().mockImplementation(()=>new Promise(()=>{}));
    const mailer=new VerificationMailer(config,undefined,fetcher);
    const pending=Array.from({length:4},()=>mailer.send(message,'row'));
    expect(await mailer.send(message,'fifth')).toBe('failed');expect(fetcher).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(8000);expect(await Promise.all(pending)).toEqual(['unknown','unknown','unknown','unknown']);
    expect(mailer.full).toBe(false);
  });
  it('synthetic test capture is reserved-only and never calls fetch',async()=>{
    const fetcher=vi.fn<typeof fetch>(),capture=vi.fn(async()=>{});
    const test={mode:'test',abuseKey:secret} as const;
    expect(new VerificationMailer(test).available).toBe(false);
    const mailer=new VerificationMailer(test,capture,fetcher);
    expect(await mailer.send(message,'row')).toBe('accepted');
    expect(await mailer.send({...message,to:'user@real-mail.ru'},'row')).toBe('failed');
    expect(fetcher).not.toHaveBeenCalled();expect(capture).toHaveBeenCalledTimes(1);
    expect(syntheticRecipient('u@example.com.evil')).toBe(false);
    expect(syntheticRecipient('u@sub.example.com')).toBe(true);
  });
});
