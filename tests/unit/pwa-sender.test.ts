import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { PwaBrowserSubscription, PwaDispatchRepository, PwaSendAdmission } from '@n4/shared';
import type { PwaSealedSecret } from '@n4/db';
import { nextPwaOccurrence } from '@n4/db';
import { inPwaQuiet, pwaWallTime } from '../../packages/db/src/pwa/dispatch.js';
import { buildEncryptedPushRequest, copyLivePushConfig, validatePushPayload } from '../../apps/api/src/pwa/request-builder.js';
import { sealPushSecret } from '../../apps/api/src/pwa/crypto.js';
import { createFixturePwaPushRuntime, createPwaPushRuntime } from '../../apps/api/src/pwa/sender.js';
import { createFixturePushTransport, isPublicPushAddress, selectPinnedPushAddress, pushRetryAfter } from '../../apps/api/src/pwa/transport.js';
import { syntheticPushConfig } from '../helpers/pwa-state.js';

const config = syntheticPushConfig(), require = createRequire(import.meta.url);
function admitted(): { admission: PwaSendAdmission<PwaSealedSecret>; key: ReturnType<typeof createECDH>; auth: string } {
  const key = createECDH('prime256v1'); key.generateKeys(); const auth = randomBytes(16).toString('base64url');
  const browser: PwaBrowserSubscription = { endpoint: 'https://updates.push.services.mozilla.com/wpush/v1/opaque%2Ftoken', expirationTime: null, keys: { p256dh: key.getPublicKey().toString('base64url'), auth } };
  const id = randomUUID(), expires = new Date(Date.now() + 300000).toISOString();
  return { key, auth, admission: { claim: { dispatchId: randomUUID(), installationId: id, leaseOwner: randomUUID(), leaseFence: '1' }, generation: 1,
    secret: sealPushSecret(config,browser,id,1), payload: { v: 1, event_id: randomUUID(), expires_at: expires, category: 'lunch', free_remaining: 3 }, payloadSnapshotAt: new Date().toISOString(), expiresAt: expires } };
}
describe('PWA schedule, native builder and closed sender guards', () => {
  it('skips missing DST local time and chooses only the first repeated instant', () => {
    expect(nextPwaOccurrence(new Date('2027-03-28T00:00:00Z'),'Europe/Berlin','02:30').toISOString()).toBe('2027-03-29T00:30:00.000Z');
    expect(nextPwaOccurrence(new Date('2026-10-25T00:00:00Z'),'Europe/Berlin','02:30').toISOString()).toBe('2026-10-25T00:30:00.000Z');
    expect(nextPwaOccurrence(new Date('2026-10-25T00:40:00Z'),'Europe/Berlin','02:30').toISOString()).toBe('2026-10-26T01:30:00.000Z');
    expect(inPwaQuiet('23:30','22:00','09:00')).toBe(true); expect(inPwaQuiet('09:00','22:00','09:00')).toBe(false);
    expect(inPwaQuiet('12:00','00:00','00:00')).toBe(false);
    expect(pwaWallTime(new Date('2026-12-09T12:00:00Z'),'Pacific/Kiritimati').date).toBe('2026-12-10');
    expect(pwaWallTime(new Date('2026-12-09T12:00:00Z'),'Etc/GMT+12').date).toBe('2026-12-09');
  });
  it('builds actual aes128gcm ciphertext and VAPID without sending, decrypting exactly the closed authorized snapshot', () => {
    const {admission,key,auth} = admitted(), request = buildEncryptedPushRequest(config,admission);
    expect(request.endpoint).toContain('opaque%2Ftoken'); expect(request.headers['Content-Encoding']).toBe('aes128gcm');
    expect(request.headers.Authorization).toMatch(/^vapid /); expect(Number(request.headers.TTL)).toBeGreaterThan(0); expect(Number(request.headers.TTL)).toBeLessThanOrEqual(900);
    const ece = require('http_ece');
    expect(JSON.parse(ece.decrypt(request.body,{version:'aes128gcm',privateKey:key,authSecret:auth}).toString())).toEqual(admission.payload);
    expect(request.body.includes(Buffer.from('free_remaining'))).toBe(false);
  });
  it('rejects unknown payload fields, invalid counts, expired clocks and substituted encrypted generation', () => {
    const {admission} = admitted();
    for (const free_remaining of [-1,11,0.5,null,'3',NaN]) expect(() => validatePushPayload({...admission.payload,free_remaining} as any)).toThrow('push_invalid_payload');
    expect(() => validatePushPayload({...admission.payload,url:'https://evil.test'} as any)).toThrow();
    expect(() => validatePushPayload({...admission.payload,expires_at:'2026-02-30T12:00:00.000Z'})).toThrow();
    expect(() => buildEncryptedPushRequest(config,{...admission,generation:2})).toThrow();
  });
  it('public DNS policy rejects private, mapped, metadata, reserved and mixed answer sets', () => {
    for(const ip of ['127.0.0.1','10.2.3.4','169.254.169.254','100.64.1.1','192.0.2.1','198.19.1.1','224.1.2.3','::1','::ffff:8.8.8.8','64:ff9b::a00:1','fc00::1','2001:db8::1','2002:a00:1::1','fe80::1%eth0']) expect(isPublicPushAddress(ip),ip).toBe(false);
    expect(isPublicPushAddress('8.8.8.8')).toBe(true); expect(isPublicPushAddress('2606:4700:4700::1111')).toBe(true);
    expect(selectPinnedPushAddress([{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}])).toBeNull();
    expect(selectPinnedPushAddress([{address:'8.8.8.8',family:6}])).toBeNull();
  });
  it('clones configuration, rejects unknown live providers and cannot enable a fixture from live constructor options', () => {
    const copied = copyLivePushConfig(config); expect(copied.keyring.get(config.activeKeyId)).not.toBe(config.keyring.get(config.activeKeyId));
    expect(() => copyLivePushConfig({...config,allowedHosts:['example.com']})).toThrow();
    expect(() => createFixturePushTransport(config,{nodeEnv:'production',origin:'https://127.0.0.1:1234',ca:Buffer.from('x')})).toThrow('push_fixture_forbidden');
    expect(() => createFixturePushTransport(config,{nodeEnv:'test',origin:'https://evil.test:1234',ca:Buffer.from('x')})).toThrow();
    expect(pushRetryAfter('60')).toBe(60000); expect(pushRetryAfter('nonsense')).toBeUndefined();
  });
  it('disabled mode cannot admit or invoke a transport and invalid local config refuses before repository calls', async () => {
    let admits=0,sends=0,reads=0;
    const repository: PwaDispatchRepository<PwaSealedSecret> = { async enqueueDue(enabled){expect(enabled).toBe(false);reads++;return 0;},async claim(enabled){expect(enabled).toBe(false);return [];},async admit(){admits++;return null;},async complete(){return false;} };
    const runtime=createFixturePwaPushRuntime({config:{mode:'disabled'},repository,nodeEnv:'test',transport:{async send(){sends++;return {kind:'response',status:202};}}});
    await runtime.runPass();await runtime.stop();expect([admits,sends,reads]).toEqual([0,0,1]);
    expect(() => createPwaPushRuntime({config:{...config,allowedHosts:['example.com']},repository})).toThrow();expect(reads).toBe(1);
  });
  it('leases only free four-send waves and drains all work before releasing the pass guard', async () => {
    const {admission}=admitted();let left=9,active=0,max=0,calls=0;
    const repository:PwaDispatchRepository<PwaSealedSecret>={async enqueueDue(){return 9;},async claim(_enabled,_owner,batch){expect(batch).toBeLessThanOrEqual(4);const count=Math.min(left,batch!);left-=count;return Array.from({length:count},()=>({...admission.claim,dispatchId:randomUUID()}));},async admit(claim){return {...admission,claim};},async complete(){return true;}};
    const runtime=createFixturePwaPushRuntime({config,repository,nodeEnv:'test',transport:{async send(){calls++;active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,5));active--;return {kind:'response',status:202};}}});
    const result=await Promise.all([runtime.runPass(),runtime.runPass()]);expect(result[0]).toEqual(result[1]);expect(calls).toBe(9);expect(max).toBe(4);expect(result[0]?.claimed).toBe(9);await runtime.stop();
  });
});
