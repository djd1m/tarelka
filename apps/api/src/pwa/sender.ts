import { randomUUID } from 'node:crypto';
import type { PwaDispatchOutcome, PwaDispatchRepository } from '@n4/shared';
import type { PwaSealedSecret } from '@n4/db';
import type { PushConfig } from './config.js';
import { buildEncryptedPushRequest, copyLivePushConfig } from './request-builder.js';
import { createPushTransport, type PushTransport, type PushTransportResult } from './transport.js';

export interface PwaPassCounts { readonly scheduled: number; readonly claimed: number; readonly admitted: number; readonly transportInvocations: number }
export interface PwaPushRuntime { runPass(batchSize?: number): Promise<PwaPassCounts>; stop(): Promise<void> }
function outcome(result: PushTransportResult): PwaDispatchOutcome {
  if (result.kind === 'unknown') return { kind: 'unknown' };
  if (result.kind === 'preconnect') return { kind: 'retry' };
  if (result.kind === 'rejected') return { kind: 'provider_rejected' };
  if (result.kind !== 'response') return { kind: 'unknown' };
  if (result.status >= 200 && result.status < 300) return { kind: 'accepted' };
  if (result.status === 404 || result.status === 410) return { kind: 'provider_gone' };
  if (result.status === 401 || result.status === 403) return { kind: 'provider_auth' };
  if (result.status === 429) return { kind: 'retry', retryAfterMs: result.retryAfterMs };
  if (result.status >= 500) return { kind: 'unknown' };
  return { kind: 'provider_rejected' };
}
interface RuntimeOptions { readonly config: PushConfig; readonly repository: PwaDispatchRepository<PwaSealedSecret> }
function runtime(options: RuntimeOptions, injected?: PushTransport): PwaPushRuntime {
  const config = options.config.mode !== 'disabled' ? copyLivePushConfig(options.config) : options.config;
  const sender = config.mode !== 'disabled' ? injected ?? createPushTransport(config) : null;
  const stop = new AbortController(); let running: Promise<PwaPassCounts> | null = null;
  async function pass(batch = 50): Promise<PwaPassCounts> {
    const counts = { scheduled: 0, claimed: 0, admitted: 0, transportInvocations: 0 };
    if (stop.signal.aborted) return counts;
    counts.scheduled = await options.repository.enqueueDue(config.mode !== 'disabled', batch);
    if (config.mode === 'disabled' || !sender) {
      await options.repository.claim(false, randomUUID(), batch); return counts;
    }
    let left = batch;
    while (left > 0 && !stop.signal.aborted) {
      // Lease only immediately available send capacity, never50 behind four sockets.
      const capacity = Math.min(4, left);
      const claims = await options.repository.claim(true, randomUUID(), capacity);
      left -= capacity; // Bound candidates examined, including rejected/skipped hints.
      if (!claims.length) break;
      counts.claimed += claims.length;
      const results = await Promise.allSettled(claims.map(async claim => {
        if (stop.signal.aborted) return;
        const admission = await options.repository.admit(claim, true, config.vapidKeyId); if (!admission) return;
        counts.admitted += 1;
        let result: PwaDispatchOutcome;
        if (stop.signal.aborted) result = { kind: 'unknown' };
        else {
          let request;
          try { request = buildEncryptedPushRequest(config, admission); }
          catch { await options.repository.complete(claim, { kind: 'provider_rejected' }); return; }
          counts.transportInvocations += 1;
          try { result = outcome(await sender.send(request, admission.expiresAt, stop.signal)); }
          catch { result = { kind: 'unknown' }; }
        }
        await options.repository.complete(claim, result);
      }));
      // Drain all sockets/DB completions before exposing failure or another pass.
      if (results.some(result => result.status === 'rejected')) throw new Error('push_pass_failed');
    }
    return counts;
  }
  return {
    runPass(batch) { if (!running) running = pass(batch).finally(() => { running = null; }); return running; },
    async stop() { stop.abort(); await running; },
  };
}
export function createPwaPushRuntime(options: RuntimeOptions): PwaPushRuntime { return runtime(options); }
export function createFixturePwaPushRuntime(options: RuntimeOptions & { readonly nodeEnv: string | undefined; readonly transport: PushTransport }): PwaPushRuntime {
  if (options.nodeEnv !== 'test') throw new Error('push_fixture_forbidden');
  return runtime(options, options.transport);
}
/** Bootstrap owns construction, errors and shutdown. No timers run on import. */
export function startPwaPushLoop(runtime: PwaPushRuntime, options: { readonly onError: () => void; readonly intervalMs?: number; readonly batchSize?: number }) {
  const interval = options.intervalMs ?? 60000, batch = options.batchSize ?? 50;
  if (interval !== 60000 || !Number.isInteger(batch) || batch < 1 || batch > 50) throw new Error('push_invalid_loop');
  let ticking: Promise<void> | null = null;
  const timer = setInterval(() => {
    if (ticking) return;
    ticking = runtime.runPass(batch).then(() => undefined).catch(options.onError).finally(() => { ticking = null; });
  }, interval); timer.unref();
  return { async stop() { clearInterval(timer); await runtime.stop(); await ticking; } };
}
