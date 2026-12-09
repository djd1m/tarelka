import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '@n4/shared';
import { startKnownPaymentMaintenance, MIN_PAYMENT_MAINTENANCE_INTERVAL_MS as INTERVAL,
  type KnownPaymentMaintenanceDeps } from '../../apps/api/src/billing/maintenance.js';
import { reconcileKnownPaymentIntents } from '../../apps/api/src/billing/reconcile.js';

vi.mock('../../apps/api/src/billing/reconcile.js',()=>({reconcileKnownPaymentIntents:vi.fn()}));
const reconcile=vi.mocked(reconcileKnownPaymentIntents);
const deferred=()=>{let resolve!:(value:{checked:number;applied:number;unavailable:number})=>void;const promise=new Promise<{checked:number;applied:number;unavailable:number}>(r=>{resolve=r;});return {promise,resolve};};
function deps(logs:string[]=[]):KnownPaymentMaintenanceDeps{return {pool:{}as KnownPaymentMaintenanceDeps['pool'],payments:{}as KnownPaymentMaintenanceDeps['payments'],holdDays:14,logger:createLogger({service:'maintenance-unit',sink:line=>logs.push(line)})};}
beforeEach(()=>{vi.useFakeTimers();reconcile.mockReset();reconcile.mockResolvedValue({checked:0,applied:0,unavailable:0});});
afterEach(()=>{vi.clearAllTimers();vi.useRealTimers();});
describe('Known payment maintenance scheduling, not automatic repayment',()=>{
  it('does no startup pass and waits at least15minutes; every pass has20ID/4flight bounds',async()=>{
    const actual=deps(),loop=startKnownPaymentMaintenance(actual);
    expect(reconcile).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(INTERVAL-1);expect(reconcile).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);expect(reconcile).toHaveBeenCalledExactlyOnceWith(actual,{limit:20,concurrency:4});
    await loop.stop();await vi.advanceTimersByTimeAsync(INTERVAL*3);expect(reconcile).toHaveBeenCalledTimes(1);
  });
  it('does not overlap a slow pass and every concurrent stop waits for its drain',async()=>{
    const pending=deferred();reconcile.mockReturnValueOnce(pending.promise);const loop=startKnownPaymentMaintenance(deps());
    await vi.advanceTimersByTimeAsync(INTERVAL*3);expect(reconcile).toHaveBeenCalledTimes(1);
    let stops=0;const first=loop.stop().then(()=>{stops++;}),second=loop.stop().then(()=>{stops++;});
    await Promise.resolve();expect(stops).toBe(0);pending.resolve({checked:1,applied:1,unavailable:0});await Promise.all([first,second]);expect(stops).toBe(2);
    await vi.advanceTimersByTimeAsync(INTERVAL*3);expect(reconcile).toHaveBeenCalledTimes(1);
  });
  it('recovers after a failed pass without logging raw provider/contact error text',async()=>{
    const logs:string[]=[];reconcile.mockRejectedValueOnce(new Error('secret buyer@example.test https://provider.test/private?key=leak'));
    const loop=startKnownPaymentMaintenance(deps(logs),{limit:2,concurrency:1,intervalMs:INTERVAL*2});
    await vi.advanceTimersByTimeAsync(INTERVAL*2);expect(logs.join('')).toContain('payment_reconcile_pass_failed');expect(logs.join('')).not.toContain('buyer@example.test');expect(logs.join('')).not.toContain('key=leak');
    await vi.advanceTimersByTimeAsync(INTERVAL*2);expect(reconcile).toHaveBeenCalledTimes(2);expect(reconcile.mock.calls[1]![1]).toEqual({limit:2,concurrency:1});await loop.stop();
  });
  it('refuses too frequent timers and out-of-bound batches/concurrency before any work',()=>{
    for(const options of [{intervalMs:0},{intervalMs:INTERVAL-1},{intervalMs:Infinity},{intervalMs:2147483648},{limit:21},{limit:0},{concurrency:5},{concurrency:0}])expect(()=>startKnownPaymentMaintenance(deps(),options)).toThrow('invalid_payment_maintenance_bounds');
    expect(reconcile).not.toHaveBeenCalled();expect(vi.getTimerCount()).toBe(0);
  });
  it('stop before the first tick cancels all future database/provider work',async()=>{
    const loop=startKnownPaymentMaintenance(deps());await loop.stop();await vi.advanceTimersByTimeAsync(INTERVAL*10);expect(reconcile).not.toHaveBeenCalled();
  });
});
