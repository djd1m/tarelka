import { createECDH } from 'node:crypto';
import { describe,expect,it,vi } from 'vitest';
import type { PwaCurrentState } from '@n4/shared';
import { beginReminderEnable,disableReminders,saveReminderPreferences,type ReminderBrowser } from '../../apps/web/app/pwa/reminder-browser';
import { parseReminderActor,parseReminderCapabilities,parseReminderCurrent,prepareReminderUi,reminderPreview,suggestedReminderPreferences,ReminderUiError,type PreparedReminder } from '../../apps/web/app/pwa/reminder-request';
import { readReminderEntry } from '../../apps/web/app/pwa/reminder-entry';

const ecdh=createECDH('prime256v1');ecdh.generateKeys();const publicKey=ecdh.getPublicKey().toString('base64url');
const preferences={...suggestedReminderPreferences('UTC'),lunch:{enabled:true,time:'12:30'}};
const unbound:PwaCurrentState={generation:1,state:'unbound',preference_version:0,preferences:null,subscription_active:false,prompt_category:null};
const active:PwaCurrentState={generation:1,state:'active',preference_version:1,preferences,subscription_active:true,prompt_category:'lunch'};
const capabilities={available:true as const,reason:'available' as const,public_key:publicKey,vapid_key_id:'test-key'};
const prepared:Extract<PreparedReminder,{available:true}>={available:true,capabilities,actor:{resetRequired:false,remaining:3},current:unbound};
const response=(data:unknown,status=200)=>new Response(JSON.stringify(status<400?{data}:{error:{code:data}}),{status,headers:{'Content-Type':'application/json'}});
function native(permission:NotificationPermission='default',existing=false){
  const unsubscribe=vi.fn(async()=>true),subscribe=vi.fn(async()=>subscription),requestPermission=vi.fn(async()=> 'granted' as NotificationPermission);
  const subscription={endpoint:'https://web.push.apple.com/test-only',expirationTime:null,options:{applicationServerKey:ecdh.getPublicKey().buffer.slice(ecdh.getPublicKey().byteOffset,ecdh.getPublicKey().byteOffset+65)},unsubscribe,
    toJSON:()=>({endpoint:'https://web.push.apple.com/test-only',expirationTime:null,keys:{p256dh:publicKey,auth:Buffer.alloc(16,7).toString('base64url')}})} as unknown as PushSubscription;
  // Use one stable buffer: separately allocated Buffer offsets are not comparable.
  Object.defineProperty(subscription,'options',{value:{applicationServerKey:Uint8Array.from(ecdh.getPublicKey()).buffer}});
  const browser:ReminderBrowser={registration:{pushManager:{subscribe,getSubscription:async()=>existing?subscription:null} as unknown as PushManager},permission:()=>permission,requestPermission,existing:existing?subscription:null};
  return {browser,subscription,subscribe,unsubscribe,requestPermission};
}
function actor(remaining:number|null=3,tier?:string){return {authenticated:tier!==undefined,...(tier?{tier}:{}),free_trial:{limit:10,used:remaining===null?null:10-remaining,remaining,historical_coverage:remaining===null?'partial':'complete'}};}

describe('PWA reminder UI privacy, permission and current-state boundaries',()=>{
  it('disabled capability is readonly and never bootstraps a device or installation',async()=>{
    const fetcher=vi.fn<typeof fetch>(async()=>response({available:false,reason:'disabled'}));
    expect(await prepareReminderUi(undefined,fetcher)).toEqual({available:false});expect(fetcher).toHaveBeenCalledTimes(1);expect(fetcher.mock.calls[0]?.[0]).toBe('/api/v1/pwa/capabilities');
  });
  it('explicit preparation recovers an anonymous cookie then proves bootstrap with current GET',async()=>{
    const requests:{path:string;init:RequestInit|undefined}[]=[];let bootstrapped=false,device=false;
    const fetcher:typeof fetch=async(input,init)=>{const path=String(input);requests.push({path,init});if(path.endsWith('capabilities'))return response(capabilities);if(path.endsWith('/auth/me'))return response(device?actor():{authenticated:false});if(path.endsWith('/auth/device')){device=true;return response({status:'created'},201);}if(path.endsWith('/installations/current')){bootstrapped=true;return response({generation:1,state:'unbound',preference_version:0},201);}return bootstrapped?response(unbound):response('unauthorized',401);};
    const loaded=await prepareReminderUi(undefined,fetcher);expect(loaded.available).toBe(true);
    expect(requests.map(r=>r.path)).toEqual(['/api/v1/pwa/capabilities','/api/v1/auth/me','/api/v1/pwa/current','/api/v1/auth/device','/api/v1/auth/me','/api/v1/pwa/installations/current','/api/v1/pwa/current']);
    for(const request of requests){expect(request.init?.cache).toBe('no-store');expect(request.init?.credentials).toBe('same-origin');if(request.init?.method!=='GET'&&request.init?.method){expect(new Headers(request.init.headers).get('idempotency-key')).toMatch(/^[a-f0-9-]{36}$/);expect(request.init.body).toBe('{}');}}
  });
  it('inactive binding refuses before bootstrap or old preferences',async()=>{
    const fetcher=vi.fn< typeof fetch >(async input=>response(String(input).endsWith('capabilities')?capabilities:{authenticated:false,session_reset_required:true}));
    await expect(prepareReminderUi(undefined,fetcher)).rejects.toMatchObject({code:'session_reset_required'});expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('strict closed capability/current shapes reject extra identity or inconsistent active state',()=>{
    expect(()=>parseReminderCapabilities({...capabilities,private_key:'secret'})).toThrow();expect(()=>parseReminderCurrent({...unbound,account_id:'foreign'})).toThrow();expect(()=>parseReminderCurrent({...active,subscription_active:false})).toThrow();expect(()=>parseReminderCurrent({...unbound,preferences})).toThrow();
  });
  it('all initial meal and quota choices stay off and exact actual Free counts use the SW formatter',()=>{
    const defaults=suggestedReminderPreferences('UTC');expect(defaults.lunch.enabled||defaults.dinner.enabled||defaults.show_remaining).toBe(false);expect(reminderPreview(defaults,{resetRequired:false,remaining:3})).toEqual([]);
    for(const remaining of [0,1,2,4,5,10]){const copy=reminderPreview({...preferences,show_remaining:true},parseReminderActor(actor(remaining)))[0]!.body;if(remaining===0)expect(copy).toContain('Бесплатные снимки закончились.');else expect(copy).toContain(String(remaining));}
    expect(reminderPreview(preferences,{resetRequired:false,remaining:3})[0]!.body).toBe('А что у тебя на обед?');
    for(const value of [actor(3,'pro'),actor(null),{authenticated:true,free_trial:actor().free_trial},{authenticated:false,free_trial:{limit:10,used:null,remaining:3,historical_coverage:'partial'}}])expect(reminderPreview({...preferences,show_remaining:true},parseReminderActor(value))[0]!.body).toBe('А что у тебя на обед?');
  });
  it('native permission starts in the direct call before subscription or a network await',async()=>{
    const n=native(),events:string[]=[];n.requestPermission.mockImplementation(()=>{events.push('permission');return Promise.resolve('granted');});
    const fetcher=vi.fn< typeof fetch >(async(_path,init)=>{events.push('network');const body=JSON.parse(String(init?.body));expect(body.preferences).toEqual(preferences);expect(body.expected_generation).toBe(1);return response(active);});
    const completion=beginReminderEnable({prepared,browser:n.browser,preferences,confirmRebind:false,replaceExisting:false},fetcher);
    expect(events).toEqual(['permission']);expect(n.subscribe).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
    expect((await completion).state).toBe('active');expect(n.subscribe).toHaveBeenCalledTimes(1);expect(events).toEqual(['permission','network']);
  });
  it('off choices, revoked unconfirmed binding and denied permission never call the native prompt',()=>{
    for(const scenario of ['off','revoked','denied']){const n=native(scenario==='denied'?'denied':'default');expect(()=>beginReminderEnable({prepared:scenario==='revoked'?{...prepared,current:{...unbound,state:'revoked'}}:prepared,browser:n.browser,preferences:scenario==='off'?suggestedReminderPreferences('UTC'):preferences,confirmRebind:false,replaceExisting:false})).toThrow();expect(n.requestPermission).not.toHaveBeenCalled();expect(n.subscribe).not.toHaveBeenCalled();}
  });
  it('default and denied native responses do not send opt-in',async()=>{
    for(const answer of ['default','denied'] as const){const n=native();n.requestPermission.mockResolvedValue(answer);const fetcher=vi.fn();await expect(beginReminderEnable({prepared,browser:n.browser,preferences,confirmRebind:false,replaceExisting:false},fetcher)).rejects.toBeInstanceOf(ReminderUiError);expect(fetcher).not.toHaveBeenCalled();expect(n.subscribe).not.toHaveBeenCalled();}
  });
  it('failed save never removes an existing matching subscription and unknown creates remain explicitly recoverable',async()=>{
    for(const existing of [true,false]){const n=native('granted',existing),fetcher=vi.fn(async()=>response('pwa_unavailable',503));await expect(beginReminderEnable({prepared,browser:n.browser,preferences,confirmRebind:false,replaceExisting:false},fetcher)).rejects.toMatchObject({status:503});expect(n.unsubscribe).not.toHaveBeenCalled();expect(n.requestPermission).not.toHaveBeenCalled();}
  });
  it('new unsupported subscription is cleaned only after definitive refusal and fresh same-generation unbound proof',async()=>{
    const n=native('granted');const fetcher:typeof fetch=async(_path,init)=>init?.method==='PUT'?response('pwa_invalid_body',422):response(unbound);
    await expect(beginReminderEnable({prepared,browser:n.browser,preferences,confirmRebind:false,replaceExisting:false},fetcher)).rejects.toMatchObject({status:422});expect(n.unsubscribe).toHaveBeenCalledTimes(1);
    const other=native('granted');await expect(beginReminderEnable({prepared,browser:other.browser,preferences,confirmRebind:false,replaceExisting:false},async(_p,init)=>init?.method==='PUT'?response('pwa_invalid_body',422):response({...active,generation:2}))).rejects.toMatchObject({status:422});expect(other.unsubscribe).not.toHaveBeenCalled();
  });
  it('actor invalidation during native subscribe sends no stale opt-in and does not unsubscribe a possible new binding',async()=>{
    const n=native('granted'),controller=new AbortController(),fetcher=vi.fn();n.subscribe.mockImplementation(async()=>{controller.abort();return n.subscription;});
    await expect(beginReminderEnable({prepared,browser:n.browser,preferences,confirmRebind:false,replaceExisting:false,signal:controller.signal},fetcher)).rejects.toMatchObject({code:'stale_context'});expect(fetcher).not.toHaveBeenCalled();expect(n.unsubscribe).not.toHaveBeenCalled();
  });
  it('a mismatched browser key needs an explicit replacement choice before any prompt',()=>{
    const n=native('default',true);Object.defineProperty(n.subscription,'options',{value:{applicationServerKey:Uint8Array.of(1,2,3).buffer},configurable:true});
    expect(()=>beginReminderEnable({prepared,browser:n.browser,preferences,confirmRebind:false,replaceExisting:false})).toThrow();expect(n.requestPermission).not.toHaveBeenCalled();expect(n.unsubscribe).not.toHaveBeenCalled();
  });
  it('saving preferences carries optimistic version and does not touch native APIs',async()=>{
    const fetcher=vi.fn< typeof fetch >(async(_p,init)=>{expect(JSON.parse(String(init?.body))).toEqual({expected_generation:1,expected_version:1,preferences});return response({...active,preference_version:2});});
    expect((await saveReminderPreferences(active,preferences,undefined,fetcher)).preference_version).toBe(2);
  });
  it('disable distinguishes server and browser acknowledgements and never unsubscribes after actor invalidation',async()=>{
    const n=native('granted',true);n.unsubscribe.mockResolvedValue(false);expect(await disableReminders(active,n.browser,undefined,async()=>response({enabled:false,generation:2}))).toEqual({server:true,browser:false});
    n.unsubscribe.mockResolvedValue(true);expect(await disableReminders(active,n.browser,undefined,async()=>response('pwa_unavailable',503))).toEqual({server:false,browser:true});
    n.unsubscribe.mockClear();const signal=new AbortController();signal.abort();expect(await disableReminders(active,n.browser,signal.signal,async()=>{throw new Error('aborted');})).toEqual({server:false,browser:false});expect(n.unsubscribe).not.toHaveBeenCalled();
  });
  it('reminder entry refreshes auth before state and cannot use stale payload count or inactive ownership',async()=>{
    const paths:string[]=[];const fetcher:typeof fetch=async(path,init)=>{paths.push(String(path));expect(init?.cache).toBe('no-store');return response(String(path).endsWith('/auth/me')?actor(1):active);};
    expect(await readReminderEntry(undefined,fetcher)).toBe('А что у тебя на обед?\nОстался 1 бесплатный снимок.');expect(paths).toEqual(['/api/v1/auth/me','/api/v1/pwa/current']);
    paths.length=0;await expect(readReminderEntry(undefined,async path=>{paths.push(String(path));return response({authenticated:false,session_reset_required:true});})).rejects.toMatchObject({code:'session_reset_required'});expect(paths).toEqual(['/api/v1/auth/me']);
  });
});
