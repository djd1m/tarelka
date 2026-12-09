import { describe, expect, it } from 'vitest';
import { checkoutRequestFingerprint, classifyRefundTotal, clawbackDelta, heldAccrualMinor, normalizeBillingEmail,
  refundSetVersion, requireSafeEntitlementEnd, resolutionRequestHash, validateFrozenPurchase,
  type PaymentIdentity, type RefundResolutionRequest } from '../../packages/db/src/billing/payments-readiness/index.js';
const identity: PaymentIdentity = { provider: 'yookassa', environment: 'test', merchantId: '12345' };
const refund = (id: string, amount: number) => ({ identity, providerRefundId: id, amountMinor: amount });

describe('P1 payment domain boundaries (not HTTP/provider acceptance)', () => {
  it('billing contact preserves local case, normalizes domain only, never conflates auth identity', () => {
    expect(normalizeBillingEmail(' User.Name+tag@EXAMPLE.Com ')).toBe('User.Name+tag@example.com');
    expect(checkoutRequestFingerprint(' User.Name+tag@EXAMPLE.Com ')).toBe(checkoutRequestFingerprint('User.Name+tag@example.com'));
    expect(checkoutRequestFingerprint('user.Name+tag@example.com')).not.toBe(checkoutRequestFingerprint('User.Name+tag@example.com'));
    for (const bad of [null, '', '.a@example.com', 'a.@example.com', 'a..b@example.com', 'a@-ex.com', 'a@ex-.com', 'a@ex..com', 'a b@example.com', 'a\r\n@example.com', 'a@example.com\n', 'а@example.com', 'a@localhost', 'a'.repeat(65)+'@example.com', 'a@'+ 'b'.repeat(64)+'.com']) expect(() => normalizeBillingEmail(bad)).toThrow('invalid_receipt_email');
  });
  it('frozen envelope rejects invalid UTF8 and malformed fiscal/contact/return/binary bounds', () => {
    const purchase = { periodDays: 30, description: 'Тарелка Pro', receipt: { version: 1 as const, email: 'A@example.com', solution: 'yoo_receipt' as const, vatCode: 1 as const, paymentSubject: 'service' as const, paymentMode: 'full_payment' as const, internet: true as const }, returnUrl: 'https://example.com/pro/return', providerRequestVersion: 1 as const, providerRequestBytes: new TextEncoder().encode('{}') };
    expect(() => validateFrozenPurchase(purchase)).not.toThrow();
    for (const altered of [{ periodDays: 0 }, { description: 'x'.repeat(129) }, { returnUrl: 'http://example.com' }, { returnUrl: 'https://user:pass@example.com' }, { providerRequestBytes: new Uint8Array([0xc3,0x28]) }, { providerRequestBytes: new Uint8Array(65537) }, { receipt: { ...purchase.receipt, vatCode: 2 } }, { receipt: { ...purchase.receipt, email: 'A@EXAMPLE.COM' } }]) expect(() => validateFrozenPurchase({ ...purchase, ...altered } as any)).toThrow();
  });
  it('exact partial/full totals and digest discriminate identity/amount and ignore delivery order', () => {
    expect(classifyRefundTotal(1000,[100,200])).toEqual({ totalMinor: 300, state: 'partial' });
    expect(classifyRefundTotal(1000,[100,200,700])).toEqual({ totalMinor: 1000, state: 'full' });
    expect(() => classifyRefundTotal(1000,[100,901])).toThrow('refund_over_total');
    expect(() => classifyRefundTotal(1000,[0])).toThrow();
    const version = refundSetVersion([refund('b',200),refund('a',100)]);
    expect(refundSetVersion([refund('a',100),refund('b',200)])).toBe(version);
    expect(refundSetVersion([refund('a',101),refund('b',200)])).not.toBe(version);
    expect(refundSetVersion([{ ...refund('a',100), identity: { ...identity, environment: 'live' } },refund('b',200)])).not.toBe(version);
    expect(() => refundSetVersion([refund('a',100),refund('a',100)])).toThrow('duplicate_refund_identity');
  });
  it('owner target is monotone and bounded; evidence/action/hash do not waive unsafe rights changes', () => {
    expect(clawbackDelta(500,100,200)).toBe(-100);
    expect(clawbackDelta(500,200,200)).toBe(-0);
    for (const args of [[500,100,99],[500,100,501],[500,-1,100],[500,100,2.1]]) expect(() => clawbackDelta(args[0]!,args[1]!,args[2]!)).toThrow();
    const request: RefundResolutionRequest = { idempotencyKey:'review-1', expectedRefundVersion:'a'.repeat(64), entitlementAction:'preserve', expectedEnd:null, newEnd:null, targetClawbackMinor:200, evidenceRef:'owner:ticket-123' };
    expect(resolutionRequestHash(request)).toMatch(/^[a-f0-9]{64}$/);
    expect(resolutionRequestHash({ ...request, targetClawbackMinor:201 })).not.toBe(resolutionRequestHash(request));
    for (const changed of [{ evidenceRef:'https://example.com/contact@example.com' }, { entitlementAction:'set_end' }, { newEnd:'2026-12-10T00:00:00Z' }]) expect(() => resolutionRequestHash({ ...request,...changed } as any)).toThrow();
    const safe = { fulfillmentState:'granted',fundedPaymentCount:1,linkedSubscription:true,periodStart:'2026-12-01T00:00:00Z',currentEnd:'2027-01-01T00:00:00Z',expectedEnd:'2027-01-01T00:00:00Z',newEnd:'2026-12-15T00:00:00Z' };
    expect(() => requireSafeEntitlementEnd(safe)).not.toThrow();
    expect(() => requireSafeEntitlementEnd({...safe,periodStart:'2026-12-01T00:00:00.000001Z',newEnd:'2026-12-01T00:00:00.000002Z'})).not.toThrow();
    expect(() => requireSafeEntitlementEnd({...safe,periodStart:'2026-12-01T00:00:00.000002Z',newEnd:'2026-12-01T00:00:00.000001Z'})).toThrow('unsafe_entitlement_change');
    for (const changed of [{ fundedPaymentCount:2 },{ linkedSubscription:false },{ fulfillmentState:null },{ expectedEnd:'2027-01-02T00:00:00Z' },{ newEnd:safe.periodStart },{ newEnd:'2027-01-02T00:00:00Z' }]) expect(() => requireSafeEntitlementEnd({ ...safe,...changed })).toThrow('unsafe_entitlement_change');
  });
  it('hold deducts remaining matured contested accrual once and excludes unresolved future maturities', () => {
    const input = { originalMinor:500, clawbackMinor:100, unresolved:true, availableAt:new Date('2026-12-01'),cutoff:new Date('2026-12-09') };
    expect(heldAccrualMinor(input)).toBe(400);
    expect(400-heldAccrualMinor(input)).toBe(0);
    expect(heldAccrualMinor({ ...input,unresolved:false })).toBe(0);
    expect(heldAccrualMinor({ ...input,availableAt:new Date('2027-01-01') })).toBe(0);
    expect(() => heldAccrualMinor({ ...input,clawbackMinor:501 })).toThrow();
  });
});
