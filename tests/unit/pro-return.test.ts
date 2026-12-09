import { describe, expect, it } from 'vitest';
import { decideFromSnapshot, MAX_POLL_ATTEMPTS } from '../../apps/web/app/pro/return/screen.js';

const paid = { intent_id: '003b849f-d803-4eb6-a45a-767bc028be55', payment_state: 'paid', fulfillment_state: 'granted', refund_state: 'none', refunded_minor: 0,
  current_period_end: '2027-01-16T00:00:00Z', receipt_registration: 'pending', mode: 'fake' };
describe('owned purchase return evidence', () => {
  it('only a complete owned payment snapshot confirms the purchase', () => { expect(decideFromSnapshot(paid, 1)).toEqual({ kind: 'confirmed', value: paid }); });
  it('a global active subscription with a date proves no particular payment', () => { expect(decideFromSnapshot({ status: 'active', current_period_end: '2027-01-16T00:00:00Z' }, 1)).toEqual({ kind: 'waiting', attempts: 1 }); });
  it('missing or malformed evidence remains waiting before the cap', () => { expect(decideFromSnapshot({}, 1)).toEqual({ kind: 'waiting', attempts: 1 }); expect(decideFromSnapshot({ ...paid, intent_id: 'foreign' }, 2).kind).toBe('waiting'); });
  it('expired and past_due labels cannot imply payment failure or automatic refund', () => { for (const status of ['expired', 'past_due']) expect(decideFromSnapshot({ status }, 1).kind).toBe('waiting'); });
  it('the finite polling cap produces unknown outcome without claiming no charge', () => {
    const state = decideFromSnapshot({}, MAX_POLL_ATTEMPTS); expect(state.kind).toBe('unconfirmed');
    if (state.kind === 'unconfirmed') { expect(state.reason).toContain('не значит, что оплата не прошла'); expect(state.reason).not.toContain('не списаны'); }
  });
  it('verified cancellation is distinct from an unknown outcome and a paid purchase', () => {
    const canceled = decideFromSnapshot({ ...paid, payment_state: 'canceled', fulfillment_state: 'unfulfilled', current_period_end: null }, 1);
    expect(canceled.kind).toBe('confirmed'); if (canceled.kind === 'confirmed') expect(canceled.value.payment_state).toBe('canceled');
  });
});
