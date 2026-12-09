import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest, type RequestOptions } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { performance } from 'node:perf_hooks';
import type { LivePushConfig } from './config.js';
import { validatePushEndpoint } from './config.js';
import type { PushRequest } from './request-builder.js';

export type PushTransportResult = { readonly kind: 'response'; readonly status: number; readonly retryAfterMs?: number }
  | { readonly kind: 'preconnect' | 'unknown' | 'rejected' };
export interface PushTransport { send(request: PushRequest, expiresAt: string, signal?: AbortSignal): Promise<PushTransportResult> }
interface Address { address: string; family: number }
const denied4 = new BlockList();
for (const [ip, bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]] as const) denied4.addSubnet(ip, bits, 'ipv4');
const global6 = new BlockList(); global6.addSubnet('2000::', 3, 'ipv6');
const denied6 = new BlockList();
for (const [ip,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]] as const) denied6.addSubnet(ip,bits,'ipv6');
export function isPublicPushAddress(address: string): boolean {
  if (address.includes('%')) return false;
  const family = isIP(address);
  return family === 4 ? !denied4.check(address, 'ipv4') : family === 6 && global6.check(address, 'ipv6') && !denied6.check(address, 'ipv6');
}
export function selectPinnedPushAddress(addresses: readonly Address[]): Address | null {
  if (!addresses.length || addresses.length > 64 || addresses.some(a => isIP(a.address) !== a.family || !isPublicPushAddress(a.address))) return null;
  return addresses[0]!;
}
export function pushRetryAfter(value: string | undefined, now = Date.now()): number | undefined {
  if (!value || value.length > 128) return undefined;
  if (/^\d{1,8}$/.test(value)) return Number(value) * 1000;
  if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) return undefined;
  const date = Date.parse(value);
  return Number.isFinite(date) && date > now && new Date(date).toUTCString() === value ? date - now : undefined;
}
const headerNames = new Set(['ttl','urgency','topic','content-length','content-type','content-encoding','authorization']);
function safeRequest(request: PushRequest, config: LivePushConfig): URL | null {
  try { validatePushEndpoint(request.endpoint, config); } catch { return null; }
  if (!Buffer.isBuffer(request.body) || request.body.length < 1 || request.body.length > 4096) return null;
  const names = new Set<string>(); let bytes = 0;
  for (const [name, value] of Object.entries(request.headers)) {
    const lower = name.toLowerCase(), text = String(value); bytes += name.length + text.length;
    if (!headerNames.has(lower) || names.has(lower) || !/^[\x20-\x7e]+$/.test(text) || bytes > 16384) return null;
    names.add(lower);
  }
  const entries = Object.fromEntries(Object.entries(request.headers).map(([key,value]) => [key.toLowerCase(),String(value)]));
  if (entries['content-encoding'] !== 'aes128gcm' || entries['content-length'] !== String(request.body.length)
    || !/^vapid\s/.test(entries.authorization ?? '') || !/^\d{1,3}$/.test(entries.ttl ?? '') || Number(entries.ttl) < 1 || Number(entries.ttl) > 900) return null;
  return new URL(request.endpoint);
}
interface Fixture { readonly origin: URL; readonly ca: Buffer; readonly resolve: (host: string) => Promise<readonly Address[]> }
function transport(config: LivePushConfig, fixture?: Fixture): PushTransport {
  let active = 0;
  const queue: Array<() => void> = [];
  async function slot(deadline: number): Promise<(() => void) | null> {
    return new Promise(resolve => {
      let finished = false;
      const start = () => {
        if (finished) return;
        finished = true; clearTimeout(timer);
        if (performance.now() >= deadline) { resolve(null); queue.shift()?.(); return; }
        active += 1; let released = false;
        resolve(() => { if (released) return; released = true; active -= 1; queue.shift()?.(); });
      };
      const timer = setTimeout(() => { if (finished) return; finished = true; const at = queue.indexOf(start); if (at >= 0) queue.splice(at,1); resolve(null); }, Math.max(1,deadline-performance.now()));
      if (active < 4) start(); else queue.push(start);
    });
  }
  return { async send(request, expiresAt, signal) {
    const url = safeRequest(request, config), expires = Date.parse(expiresAt);
    if (!url || !Number.isFinite(expires)) return { kind: 'rejected' };
    const deadline = performance.now() + Math.min(10000, expires - Date.now());
    if (deadline <= performance.now() || signal?.aborted) return { kind: 'unknown' };
    const release = await slot(deadline); if (!release) return { kind: 'unknown' };
    try {
      let done = false;
      return await new Promise<PushTransportResult>(resolve => {
        let outgoing: ReturnType<typeof httpsRequest> | undefined;
        const finish = (result: PushTransportResult) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); resolve(performance.now() >= deadline || Date.now() >= expires ? { kind: 'unknown' } : result); };
        const abort = () => { finish({ kind: 'unknown' }); outgoing?.destroy(); };
        const timer = setTimeout(abort, Math.max(1,deadline-performance.now()));
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) { abort(); return; }
        const resolveHost = fixture?.resolve ?? (async (host: string) => dnsLookup(host, { all: true, verbatim: true }));
        void resolveHost(url.hostname).then(addresses => {
          if (done || performance.now() >= deadline || Date.now() >= expires) { abort(); return; }
          const pinned = selectPinnedPushAddress(addresses);
          if (!pinned) { finish({ kind: 'rejected' }); return; }
          const dial = fixture ? { address: '127.0.0.1', family: 4 } : pinned;
          const lookup: LookupFunction = (_host, options, callback) => {
            if (typeof options === 'object' && options.all) callback(null, [dial]); else callback(null, dial.address, dial.family);
          };
          const options: RequestOptions = { method: 'POST', hostname: url.hostname, port: fixture ? Number(fixture.origin.port) : 443,
            path: url.pathname, servername: url.hostname, rejectUnauthorized: true, lookup, agent: false, maxHeaderSize: 8192,
            headers: { ...request.headers, Host: url.hostname }, ...(fixture ? { ca: fixture.ca } : {}) };
          let connected = false;
          try {
            outgoing = httpsRequest(options, response => {
              let bytes = 0;
              response.on('data', (chunk: Buffer) => { bytes += chunk.length; if (bytes > 8192) { finish({ kind: 'unknown' }); response.destroy(); outgoing?.destroy(); } });
              response.once('aborted', () => finish({ kind: 'unknown' })); response.once('error', () => finish({ kind: 'unknown' }));
              response.once('end', () => {
                if (!response.complete || !response.statusCode) { finish({ kind: 'unknown' }); return; }
                const retry = pushRetryAfter(Array.isArray(response.headers['retry-after']) ? undefined : response.headers['retry-after']);
                finish({ kind: 'response', status: response.statusCode, ...(retry === undefined ? {} : { retryAfterMs: retry }) });
              });
            });
            outgoing.once('socket', socket => { socket.once('connect', () => { connected = true; }); });
            outgoing.once('error', (error: NodeJS.ErrnoException) => finish({ kind: !connected && ['ECONNREFUSED','ENETUNREACH','EHOSTUNREACH'].includes(error.code ?? '') ? 'preconnect' : 'unknown' }));
            outgoing.end(request.body);
          } catch { finish({ kind: 'unknown' }); outgoing?.destroy(); }
        }).catch((error: NodeJS.ErrnoException) => finish({ kind: ['ENOTFOUND','EAI_AGAIN'].includes(error.code ?? '') ? 'preconnect' : 'unknown' }));
      });
    } finally { release(); }
  } };
}
/** Production constructor has no resolver, proxy, request or dial override parameter. */
export function createPushTransport(config: LivePushConfig): PushTransport { return transport(config); }
/** Local test constructor only. A live/env hostname option cannot reach this path. */
export function createFixturePushTransport(config: LivePushConfig, fixture: {
  readonly nodeEnv: string | undefined; readonly origin: string; readonly ca: Buffer;
  readonly resolve?: (host: string) => Promise<readonly Address[]>;
}): PushTransport {
  const origin = new URL(fixture.origin);
  if (fixture.nodeEnv !== 'test' || origin.protocol !== 'https:' || origin.hostname !== '127.0.0.1' || !origin.port
    || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password || !fixture.ca.length) throw new Error('push_fixture_forbidden');
  return transport(config, { origin, ca: Buffer.from(fixture.ca), resolve: fixture.resolve ?? (async () => [{ address: '8.8.8.8', family: 4 }]) });
}
