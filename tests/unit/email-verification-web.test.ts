import { loadAppOrigin } from '../../apps/web/env.js';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMAIL_PROOF_BOOTSTRAP, isEmailConfirmationPath } from '../../apps/web/app/auth/confirmation-path.js';
import { fetchMe, REGISTER_URL, LOGIN_URL, submitCredentials } from '../../apps/web/app/auth/auth-request.js';
import { emailProofRequest } from '../../apps/web/app/auth/email-proof-request.js';
import { watchAccountRefresh } from '../../apps/web/app/auth/account-refresh.js';
import { AUTH_STATE_CHANGED_EVENT } from '../../apps/web/app/auth/auth-lifecycle.js';
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
afterEach(()=>vi.unstubAllGlobals());
describe('trusted confirmation surface and synchronous token bootstrap',()=>{
  it.each(['/auth/confirm-registration','/auth/verify-email','/auth/%63onfirm-registration','/%61uth/verify-email','/auth/verify-email/','/auth/%2576erify-email'])('classifies confirmation aliases conservatively: %s',path=>expect(isEmailConfirmationPath(path)).toBe(true));
  it.each(['/settings','/auth/login','/auth/verify-email-other','/auth/%bad','/auth/verify-email/child'])('does not classify unrelated routes: %s',path=>expect(isEmailConfirmationPath(path)).toBe(false));
  it('requires an explicit HTTPS public origin for alias redirects, never a proxy or return fallback',()=>{
    expect(loadAppOrigin({APP_ORIGIN:'https://tarelka.test'})).toBe('https://tarelka.test');
    for(const bad of [undefined,'','http://tarelka.test','https://user:pass@tarelka.test','https://tarelka.test/path','https://tarelka.test/?return=evil'])expect(()=>loadAppOrigin({APP_ORIGIN:bad})).toThrow();
  });
  it('clears fragment before reading its token and never uses storage, requests or logs',()=>{
    const token='x'.repeat(43),calls:string[]=[];const location={hash:'#token='+token,pathname:'/auth/verify-email',search:'?return=https://evil.test'};
    const window:{__n4EmailProof?:{token:string}}={};
    const history={replaceState(_state:unknown,_title:string,url:string){calls.push(url);location.hash='';}};
    runInNewContext(EMAIL_PROOF_BOOTSTRAP,{window,history,location,URLSearchParams});
    expect(calls).toEqual(['/auth/verify-email?return=https://evil.test']);expect(location.hash).toBe('');
    expect(window.__n4EmailProof?.token).toBe(token);expect(window.__n4EmailProof?.token).toBe(token);
    expect(EMAIL_PROOF_BOOTSTRAP).not.toMatch(/localStorage|sessionStorage|fetch\(|console\./);
  });
});
describe('202 is pending proof, never successful account creation',()=>{
  it('classifies new registration202 separately and refuses an obsolete201 registration response',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(json({data:{verification_required:true,email:'a@example.test'}},202))
      .mockResolvedValueOnce(json({data:{email:'a@example.test'}},201)).mockResolvedValueOnce(json({data:{email:'a@example.test',diary_migrated:2}})));
    expect(await submitCredentials(REGISTER_URL,'a@example.test','synthetic-password')).toEqual({kind:'verification_required',email:'a@example.test'});
    expect((await submitCredentials(REGISTER_URL,'a@example.test','synthetic-password')).kind).toBe('rejected');
    expect(await submitCredentials(LOGIN_URL,'a@example.test','synthetic-password')).toMatchObject({kind:'ok',diaryMigrated:2});
  });
  it('keeps disabled unavailable distinct from an issued ambiguous delivery and exposes retry timing',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(json({error:{code:'email_unavailable'}},503))
      .mockResolvedValueOnce(json({error:{code:'email_delivery_unknown'}},503))
      .mockResolvedValueOnce(new Response('{}',{status:429,headers:{'Retry-After':'12'}})));
    expect(await submitCredentials(REGISTER_URL,'a@example.test','synthetic-password')).toMatchObject({kind:'rejected',verificationPending:false});
    expect(await submitCredentials(REGISTER_URL,'a@example.test','synthetic-password')).toMatchObject({kind:'rejected',verificationPending:true});
    expect(await submitCredentials(REGISTER_URL,'a@example.test','synthetic-password')).toMatchObject({kind:'rejected',retryAfter:12});
  });
  it('does not turn a failed me or invalid verification flags into a guest/verified account',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(json({data:{authenticated:false}},503))
      .mockResolvedValueOnce(json({data:{authenticated:true,email_verified:'yes'}}))
      .mockResolvedValueOnce(json({data:{authenticated:false,email_verification_available:false}})));
    await expect(fetchMe()).rejects.toThrow();await expect(fetchMe()).rejects.toThrow();
    expect(await fetchMe()).toEqual({authenticated:false,email_verification_available:false});
  });
});
describe('explicit proof requests and account-return refresh',()=>{
  it('sends only token/password to the fixed confirmation endpoint, no return or actor id',async()=>{
    const request=vi.fn().mockResolvedValue(json({data:{registration_complete:true}},201));vi.stubGlobal('fetch',request);
    expect(await emailProofRequest('register','x'.repeat(43),'synthetic-password')).toEqual({kind:'complete'});
    expect(request.mock.calls[0]![0]).toBe('/api/v1/auth/register/confirm');
    expect(JSON.parse(request.mock.calls[0]![1].body)).toEqual({token:'x'.repeat(43),password:'synthetic-password'});
    expect(request.mock.calls[0]![1]).toMatchObject({credentials:'same-origin',cache:'no-store'});
  });
  it.each([[428,'registration_password_required'],[410,'verification_invalid'],[503,'email_delivery_unknown'],[401,'authentication_required']])('preserves required recovery at %i',async(status,code)=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(json({error:{code}},Number(status))));
    expect(await emailProofRequest('register','x'.repeat(43))).toMatchObject({kind:'error',code});
  });
  it('coalesces focus/visibility while re-reading after an auth invalidation during an older read',async()=>{
    const window=new EventTarget(),document=Object.assign(new EventTarget(),{visibilityState:'visible'});
    vi.stubGlobal('window',window);vi.stubGlobal('document',document);vi.stubGlobal('BroadcastChannel',undefined);
    let release:()=>void=()=>{};const refresh=vi.fn().mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve;})).mockResolvedValue(undefined),invalidate=vi.fn();
    const stop=watchAccountRefresh(refresh,invalidate);window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));
    expect(refresh).toHaveBeenCalledTimes(1);window.dispatchEvent(new Event(AUTH_STATE_CHANGED_EVENT));expect(invalidate).toHaveBeenCalledTimes(1);
    release();await new Promise(resolve=>setTimeout(resolve,0));expect(refresh).toHaveBeenCalledTimes(2);
    stop();window.dispatchEvent(new Event('focus'));expect(refresh).toHaveBeenCalledTimes(2);
  });
});
