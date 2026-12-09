import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import type { PwaBrowserSubscription, PwaSendAdmission } from '@n4/shared';
import type { PwaSealedSecret } from '@n4/db';
import { syntheticPushConfig } from '../helpers/pwa-state.js';
import { localPushFixture, type LocalPushFixture } from '../helpers/pwa-tls-fixture.js';
import { sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { buildEncryptedPushRequest, type PushRequest } from '../../apps/api/src/pwa/request-builder.js';
import { createFixturePushTransport, createPushTransport } from '../../apps/api/src/pwa/transport.js';

const config=syntheticPushConfig();let fixture:LocalPushFixture;
beforeAll(async()=>{fixture=await localPushFixture();});beforeEach(()=>{fixture.requests.length=0;fixture.respond((_req,res)=>{res.writeHead(202);res.end();});});afterAll(async()=>{await fixture.close();});
function request(): {request:PushRequest;expires:string}{const key=createECDH('prime256v1');key.generateKeys();const subscription:PwaBrowserSubscription={endpoint:'https://updates.push.services.mozilla.com/wpush/v1/opaque%2Ftuple',expirationTime:null,keys:{p256dh:key.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};const id=randomUUID(),expires=new Date(Date.now()+300000).toISOString();const admission:PwaSendAdmission<PwaSealedSecret>={claim:{installationId:id,dispatchId:randomUUID(),leaseOwner:randomUUID(),leaseFence:'1'},generation:1,secret:sealPushSecret(config,subscription,id,1),payload:{v:1,event_id:randomUUID(),expires_at:expires,category:'dinner'},payloadSnapshotAt:new Date().toISOString(),expiresAt:expires};return {request:buildEncryptedPushRequest(config,admission),expires};}
const transport=()=>createFixturePushTransport(config,{nodeEnv:process.env.NODE_ENV,origin:fixture.origin,ca:fixture.ca});
describe('Actual constrained TLS Web Push transport',()=>{
  it('pins local fixture while preserving reviewed Host, TLS identity, opaque path and encrypted request',async()=>{
    const prepared=request();expect(await transport().send(prepared.request,prepared.expires)).toEqual({kind:'response',status:202});
    expect(fixture.requests).toHaveLength(1);const seen=fixture.requests[0]!;expect(seen.path).toBe('/wpush/v1/opaque%2Ftuple');expect(seen.headers.host).toBe('updates.push.services.mozilla.com');expect(seen.headers.authorization).toMatch(/^vapid /);expect(seen.headers['content-encoding']).toBe('aes128gcm');expect(seen.body).toEqual(prepared.request.body);
  });
  it('returns explicit status without redirect/retry and bounds Retry-After independently',async()=>{
    for(const status of [201,202,204,302,400,401,403,404,410,413,429,500]){fixture.respond((_req,res)=>{res.writeHead(status,{'Location':'https://evil.test/','Retry-After':'120'});res.end();});const prepared=request();expect(await transport().send(prepared.request,prepared.expires)).toEqual({kind:'response',status,retryAfterMs:120000});}
    expect(fixture.requests).toHaveLength(12);
  });
  it('rejects unknown hosts, header injection, empty/private/mixed DNS before any secret-bearing request',async()=>{
    const prepared=request();let dns=0;const guarded=createFixturePushTransport(config,{nodeEnv:process.env.NODE_ENV,origin:fixture.origin,ca:fixture.ca,resolve:async()=>{dns++;return [{address:'127.0.0.1',family:4}];}});
    expect(await guarded.send({...prepared.request,endpoint:'https://example.com/push'},prepared.expires)).toEqual({kind:'rejected'});expect(dns).toBe(0);
    expect(await guarded.send({...prepared.request,headers:{...prepared.request.headers,'X-Injected':'value'}},prepared.expires)).toEqual({kind:'rejected'});expect(dns).toBe(0);
    expect(await guarded.send(prepared.request,prepared.expires)).toEqual({kind:'rejected'});expect(dns).toBe(1);
    for(const answers of [[],[{address:'8.8.8.8',family:4},{address:'::ffff:127.0.0.1',family:6}]]){const sender=createFixturePushTransport(config,{nodeEnv:process.env.NODE_ENV,origin:fixture.origin,ca:fixture.ca,resolve:async()=>answers});expect(await sender.send(prepared.request,prepared.expires)).toEqual({kind:'rejected'});}
    expect(fixture.requests).toHaveLength(0);
    // Unknownhost refusal uses the production constructor too; no DNS dial override exists.
    expect(await createPushTransport(config).send({...prepared.request,endpoint:'https://example.com/push'},prepared.expires)).toEqual({kind:'rejected'});
  });
  it('does not trust a pinned server with a certificate for another reviewed provider',async()=>{
    const prepared=request();const sender=createFixturePushTransport({...config,allowedHosts:['fcm.googleapis.com']},{nodeEnv:process.env.NODE_ENV,origin:fixture.origin,ca:fixture.ca});
    expect(await sender.send({...prepared.request,endpoint:'https://fcm.googleapis.com/fcm/send/opaque'},prepared.expires)).toEqual({kind:'unknown'});expect(fixture.requests).toHaveLength(0);
  });
  it('caps chunked response bytes and treats a reset after request receipt as unknown without retry',async()=>{
    const prepared=request();fixture.respond((_req,res)=>{res.writeHead(202);res.write(Buffer.alloc(5000,0x61));res.end(Buffer.alloc(5000,0x62));});expect(await transport().send(prepared.request,prepared.expires)).toEqual({kind:'unknown'});
    fixture.respond((_req,res)=>{res.socket?.destroy();});expect(await transport().send(prepared.request,prepared.expires)).toEqual({kind:'unknown'});expect(fixture.requests).toHaveLength(2);
  });
  it('one actual ten-second deadline covers a stalled response body after successful headers',async()=>{
    fixture.respond((_req,res)=>{res.writeHead(202);res.write('first');});const prepared=request(),started=performance.now();
    expect(await transport().send(prepared.request,prepared.expires)).toEqual({kind:'unknown'});expect(performance.now()-started).toBeGreaterThanOrEqual(9900);expect(performance.now()-started).toBeLessThan(12000);expect(fixture.requests).toHaveLength(1);
  },15000);
  it('one actual ten-second deadline also covers DNS and ignores a late resolver without making HTTP',async()=>{
    const sender=createFixturePushTransport(config,{nodeEnv:process.env.NODE_ENV,origin:fixture.origin,ca:fixture.ca,resolve:async()=>new Promise(resolve=>{setTimeout(()=>resolve([{address:'8.8.8.8',family:4}]),10500);})});const prepared=request(),started=performance.now();
    expect(await sender.send(prepared.request,prepared.expires)).toEqual({kind:'unknown'});expect(performance.now()-started).toBeGreaterThanOrEqual(9900);await new Promise(r=>setTimeout(r,600));expect(fixture.requests).toHaveLength(0);
  },15000);
  it('hard per-transport concurrency cap4 and abort discard waiting work',async()=>{
    let active=0,maximum=0;fixture.respond((_req,res)=>{active++;maximum=Math.max(maximum,active);setTimeout(()=>{active--;res.writeHead(202);res.end();},30);});const prepared=request(),sender=transport();const results=await Promise.all(Array.from({length:12},()=>sender.send(prepared.request,prepared.expires)));expect(results.every(r=>r.kind==='response')).toBe(true);expect(maximum).toBe(4);expect(fixture.requests).toHaveLength(12);
    const aborted=new AbortController();aborted.abort();expect(await sender.send(prepared.request,prepared.expires,aborted.signal)).toEqual({kind:'unknown'});expect(fixture.requests).toHaveLength(12);
  });
});
